import path from "node:path";
import crypto from "node:crypto";
import { agentLinkName, getAgentSkillsDir, getPaths } from "./paths.js";
import {
  assertWritableSchema,
  canonicalizeLegacySkillId,
  readArchiveManifest,
  readExternalImports,
  readLock,
  readMetadata,
  writeArchiveManifest,
  writeLock,
  writeMetadata,
} from "./store.js";
import { rebuildCache, scanCacheEntries, scanInstalledSkills } from "./scan.js";
import type {
  ArchivedSkill,
  BatchFailure,
  Change,
  InstalledSkill,
  SkillLockEntry,
} from "./types.js";
import { resolveSkillRefs } from "./refs.js";
import { CLI_VERSION } from "../version.js";
import { CliError, messageFromError } from "../lib/errors.js";
import {
  createAgentLink,
  ensureDir,
  isSymlinkOrJunction,
  movePath,
  normalizePath,
  pathExists,
  pathsEqual,
  removeAgentLink,
  snapshotFile,
  restoreSnapshot,
} from "../lib/io.js";

export interface ArchiveOptions {
  dryRun?: boolean;
}

export interface ArchiveResult {
  archived: string[];
  failed: BatchFailure[];
  changes: Change[];
}

export interface RestoreResult {
  skippedAgents?: string[];
  restored: string[];
  failed: BatchFailure[];
  changes: Change[];
}

export function formatRestoreData(
  result: Awaited<ReturnType<typeof restoreArchiveIds>>,
  dryRun: boolean,
) {
  if (!dryRun) {
    return result;
  }

  return {
    dryRun: true,
    skippedAgents: result.skippedAgents,
    wouldRestore: result.restored,
    failed: result.failed,
    changes: result.changes,
  };
}

export async function listArchivedSkills(home?: string): Promise<ArchivedSkill[]> {
  const manifest = await readArchiveManifest(home);
  return Object.values(manifest.skills).sort((left, right) => {
    const timeDelta = right.archivedAt - left.archivedAt;
    return timeDelta === 0 ? left.name.localeCompare(right.name) : timeDelta;
  });
}

export async function archiveSkillRefs(
  home: string | undefined,
  refs: string[],
  options: ArchiveOptions = {},
): Promise<ArchiveResult> {
  const installed = await scanInstalledSkills(home);
  const resolved = resolveSkillRefs(installed, refs);
  const result: ArchiveResult = { archived: [], failed: [], changes: [] };
  const schemaError = await getWritableSchemaError(home);

  for (const item of resolved) {
    try {
      if (!("skill" in item)) {
        result.failed.push({ ref: item.ref, error: item.error });
        continue;
      }
      if (schemaError) {
        result.failed.push({ ref: item.ref, error: schemaError.message });
        continue;
      }

      if (result.archived.includes(item.skill.id)) throw new CliError("Skill already included in this batch.");
      const changes = await planArchive(home, item.skill);
      result.changes.push(...changes);
      if (!options.dryRun) {
        await archiveOne(home, item.skill);
      }
      result.archived.push(item.skill.id);
    } catch (error) {
      result.failed.push({ ref: item.ref, error: messageFromError(error) });
    }
  }

  return result;
}

export async function restoreArchiveIds(
  home: string | undefined,
  archiveIds: string[],
  options: ArchiveOptions = {},
): Promise<RestoreResult> {
  const result: RestoreResult = { restored: [], failed: [], changes: [] };
  const schemaError = await getWritableSchemaError(home);

  const reserved = new Set<string>();
  for (const archiveId of archiveIds) {
    try {
      validateSimpleId(archiveId, "archive id");
      if (schemaError) {
        result.failed.push({ ref: archiveId, error: schemaError.message });
        continue;
      }
      const archived = (await readArchiveManifest(home)).skills[archiveId];
      const skipped: string[] = [];
      for (const [agent, enabled] of Object.entries(archived?.apps ?? {})) {
        const root = getAgentSkillsDir(home, agent);
        if (enabled && (!root || !(await pathExists(root)))) skipped.push(agent);
      }

      const changes = await planRestore(home, archiveId);
      const targets = changes.flatMap((change) =>
        change.action === "move" && change.target ? [change.target] :
          change.action === "create-link" ? [change.path] : []);
      if (targets.some((target) => reserved.has(target))) throw new CliError("Restore destination already used in this batch.");
      result.changes.push(...changes);
      if (!options.dryRun) {
        await restoreOne(home, archiveId);
      }
      for (const target of targets) reserved.add(target);
      result.restored.push(archiveId);
      if (skipped.length) result.skippedAgents = [...new Set([...(result.skippedAgents ?? []), ...skipped])];
    } catch (error) {
      result.failed.push({ ref: archiveId, error: messageFromError(error) });
    }
  }

  return result;
}

export function makeArchiveId(skillId: string, directory: string): string {
  const shortHash = crypto.createHash("sha256").update(skillId).digest("hex").slice(0, 16);
  const safeName =
    directory
      .split(/[\\/]/)
      .at(-1)
      ?.replace(/[^a-zA-Z0-9_.-]/g, "-") || "skill";
  return `${safeName}-${shortHash}`;
}

async function planArchive(home: string | undefined, skill: InstalledSkill): Promise<Change[]> {
  if (skill.origin === "external") {
    throw new CliError("External imports cannot be archived because their source folders are owned by the user.");
  }
  const homePath = skill.homePath;
  if (!homePath || !(await pathExists(homePath)) || (await isSymlinkOrJunction(homePath))) {
    throw new CliError(`Skill home path is not an archiveable directory: ${homePath ?? "(missing)"}`);
  }

  const archiveId = makeArchiveId(skill.id, skill.directory);
  validateSimpleId(archiveId, "archive id");
  const archiveDir = path.join(getPaths(home).archiveSkillsDir, archiveId);
  if (await pathExists(archiveDir)) {
    throw new CliError(`Cannot archive ${skill.name}: archive destination already exists at ${archiveDir}`);
  }

  const manifest = await readArchiveManifest(home);
  if (manifest.skills[archiveId]) {
    throw new CliError(`Skill is already archived: ${skill.name}`);
  }

  const changes: Change[] = [{ action: "move", path: homePath, target: archiveDir }];
  for (const [agent, enabled] of Object.entries(skill.apps)) {
    if (!enabled) {
      continue;
    }
    const agentDir = getAgentSkillsDir(home, agent);
    if (!agentDir) {
      continue;
    }
    const linkPath = path.join(agentDir, agentLinkName(skill.directory));
    if ((await isSymlinkOrJunction(linkPath)) && homePath && (await pathsEqual(linkPath, homePath))) {
      changes.push({ action: "remove-link", path: linkPath });
    }
  }
  changes.push({ action: "write", path: getPaths(home).archiveManifestFile });
  if (skill.origin === "ssot" && (await readLock(home)).skills[skill.directory]) {
    changes.push({ action: "write", path: getPaths(home).agentLockFile });
  }
  changes.push({ action: "write", path: getPaths(home).metadataFile });
  changes.push({ action: "write", path: getPaths(home).skillsCacheFile });
  return changes;
}

async function archiveOne(home: string | undefined, skill: InstalledSkill): Promise<void> {
  const paths = getPaths(home);
  const homePath = skill.homePath;
  if (!homePath) {
    throw new CliError("Skill has no physical home path, cannot archive");
  }

  const lock = await readLock(home);
  const manifest = await readArchiveManifest(home);
  const imports = await readExternalImports(home);
  assertWritableSchema(lock, manifest, imports);

  const snapshots = await Promise.all([
    snapshotFile(paths.archiveManifestFile),
    snapshotFile(paths.agentLockFile),
    snapshotFile(paths.metadataFile),
    snapshotFile(paths.skillsCacheFile),
  ]);
  const archiveId = makeArchiveId(skill.id, skill.directory);
  const archiveDir = path.join(paths.archiveSkillsDir, archiveId);
  const lockKey = skill.origin === "ssot" && lock.skills[skill.directory] ? skill.directory : null;
  const lockEntryRaw = lockKey ? lock.skills[lockKey] : null;
  const lockEntry = lockEntryRaw ? structuredClone(lockEntryRaw) : null;
  const removedAgents: string[] = [];
  let moved = false;

  try {
    await planArchive(home, skill);

    manifest.skills[archiveId] = makeArchivedSkill(skill, archiveId, lockKey, lockEntry);
    await writeArchiveManifest(home, manifest);

    for (const [agent, enabled] of Object.entries(skill.apps)) {
      if (!enabled) {
        continue;
      }
      const agentDir = getAgentSkillsDir(home, agent);
      if (!agentDir) {
        continue;
      }
      const linkPath = path.join(agentDir, agentLinkName(skill.directory));
      if (await removeAgentLink(linkPath, homePath)) {
        removedAgents.push(agent);
      }
    }

    await movePath(homePath, archiveDir);
    moved = true;

    if (lockKey) {
      delete lock.skills[lockKey];
      await writeLock(home, lock);
    }

    const metadata = await readMetadata(home);
    delete metadata.entries[skill.id];
    await writeMetadata(home, metadata);
    await rebuildCache(home);
  } catch (error) {
    const recovery = await rollbackArchive(home, skill, homePath, archiveDir, moved, removedAgents, snapshots);
    throw archiveRecoveryError(error, recovery, homePath, archiveDir);
  }
}

async function planRestore(home: string | undefined, archiveId: string): Promise<Change[]> {
  const manifest = await readArchiveManifest(home);
  const archived = manifest.skills[archiveId];
  if (!archived) {
    throw new CliError(`Archived skill not found: ${archiveId}`);
  }

  const archiveDir = path.join(getPaths(home).archiveSkillsDir, archiveId);
  if (!(await pathExists(archiveDir))) {
    throw new CliError(`Archived directory is missing: ${archiveDir}`);
  }

  const archivedSkillMd = path.join(archiveDir, "SKILL.md");
  if (!(await pathExists(archivedSkillMd))) {
    throw new CliError(
      `Archived SKILL.md is missing for ${archiveId}: ${archivedSkillMd}. The archive entry exists, but its files may have been moved or deleted outside Skill Zoo.`,
    );
  }

  const restorePath = getRestorePath(home, archived);
  if (archived.origin === "ssot" && archived.lockEntry && archived.lockKey != null &&
      normalizePath(archived.lockKey) !== normalizePath(archived.directory)) {
    throw new CliError("The archived installation record names a different skill directory. The archive was preserved.");
  }
  const retained = (await readExternalImports(home)).imports[archived.originalSkillId];
  const root = archived.origin === "ssot" ? getPaths(home).agentsSkillsDir
    : archived.homeAgent && getAgentSkillsDir(home, archived.homeAgent);
  const parts = normalizePath(archived.directory).split("/");
  if (parts.some(part => !part || part === "." || part === "..")) {
    throw new CliError("Invalid archived skill directory.");
  }
  const expected = retained?.sourcePath ?? (root && path.join(root, ...parts));
  if (!expected || path.resolve(expected) !== path.resolve(restorePath)) {
    throw new CliError("Archived path no longer matches its owner. The archive was preserved.");
  }
  if (root && !retained) {
    let parent = root;
    for (const part of parts.slice(0, -1)) {
      parent = path.join(parent, part);
      if (await isSymlinkOrJunction(parent)) throw new CliError("Restore parent is a directory link.");
    }
  }
  if (await pathExists(restorePath)) {
    throw new CliError(`Cannot restore: destination already exists at ${restorePath}`);
  }

  const changes: Change[] = [{ action: "move", path: archiveDir, target: restorePath }];
  for (const [agent, enabled] of Object.entries(archived.apps)) {
    if (!enabled) {
      continue;
    }
    const agentDir = getAgentSkillsDir(home, agent);
    if (!agentDir || !(await pathExists(agentDir))) {
      continue;
    }

    const linkPath = path.join(agentDir, agentLinkName(archived.directory));
    if (path.resolve(linkPath) === path.resolve(restorePath)) {
      continue;
    }

    if (await pathExists(linkPath)) {
      if (await pathsEqual(linkPath, restorePath)) {
        continue;
      }
      if (await isSymlinkOrJunction(linkPath)) {
        throw new CliError(`Restore agent link failed: ${linkPath} already points to a different target.`);
      }
      throw new CliError(`Restore agent link failed: destination already exists at ${linkPath} and is a real directory, not a symlink.`);
    }

    changes.push({ action: "create-link", path: linkPath, target: restorePath });
  }
  changes.push({ action: "write", path: getPaths(home).archiveManifestFile });
  if (archived.origin === "ssot" && archived.lockEntry) {
    changes.push({ action: "write", path: getPaths(home).agentLockFile });
  }
  changes.push({ action: "write", path: getPaths(home).metadataFile });
  changes.push({ action: "write", path: getPaths(home).skillsCacheFile });
  return changes;
}

async function restoreOne(home: string | undefined, archiveId: string): Promise<void> {
  const paths = getPaths(home);
  const lock = await readLock(home);
  const manifest = await readArchiveManifest(home);
  const imports = await readExternalImports(home);
  assertWritableSchema(lock, manifest, imports);

  const archived = manifest.skills[archiveId];
  if (!archived) {
    throw new CliError(`Archived skill not found: ${archiveId}`);
  }

  const archiveDir = path.join(paths.archiveSkillsDir, archiveId);
  const restorePath = getRestorePath(home, archived);
  const snapshots = await Promise.all([
    snapshotFile(paths.archiveManifestFile),
    snapshotFile(paths.agentLockFile),
    snapshotFile(paths.metadataFile),
    snapshotFile(paths.skillsCacheFile),
  ]);
  const restoredAgents: string[] = [];
  let moved = false;

  try {
    await planRestore(home, archiveId);
    await ensureDir(path.dirname(restorePath));
    await movePath(archiveDir, restorePath);
    moved = true;

    const scanned = await scanCacheEntries(home);
    const expectedId =
      canonicalizeLegacySkillId(archived.originalSkillId) ?? archived.originalSkillId;
    if (!scanned.some((entry) => entry.id === expectedId && entry.homePath === normalizePath(restorePath))) {
      throw new CliError(
        "Restored home does not match the recorded skill identity. The archive was preserved.",
      );
    }

    if (archived.origin === "ssot" && archived.lockEntry) {
      lock.skills[normalizePath(archived.directory)] = archived.lockEntry;
      await writeLock(home, lock);
    }

    const metadata = await readMetadata(home);
    const metadataKey = canonicalizeLegacySkillId(archived.originalSkillId) ?? archived.originalSkillId;
    if (archived.starred || archived.isMine) {
      const existing = metadata.entries[metadataKey];
      metadata.entries[metadataKey] = {
        starred: (existing?.starred ?? false) || archived.starred,
        isMine: (existing?.isMine ?? false) || archived.isMine,
      };
    } else {
      delete metadata.entries[metadataKey];
    }
    await writeMetadata(home, metadata);

    for (const [agent, enabled] of Object.entries(archived.apps)) {
      if (!enabled) {
        continue;
      }
      const agentDir = getAgentSkillsDir(home, agent);
      if (!agentDir || !(await pathExists(agentDir))) {
        continue;
      }

      const linkPath = path.join(agentDir, agentLinkName(archived.directory));
      if (await pathExists(linkPath)) {
        if (await pathsEqual(linkPath, restorePath)) {
          continue;
        }
        if (await isSymlinkOrJunction(linkPath)) {
          throw new CliError(`Restore agent link failed: ${linkPath} already points to a different target.`);
        }
        throw new CliError(
          `Restore agent link failed: destination already exists at ${linkPath} and is a real directory, not a symlink.`,
        );
      }

      if (await createAgentLink(linkPath, restorePath)) restoredAgents.push(agent);
    }

    delete manifest.skills[archiveId];
    await writeArchiveManifest(home, manifest);
    await rebuildCache(home);
  } catch (error) {
    const recovery = await rollbackRestore(home, archived, archiveDir, restorePath, moved, restoredAgents, snapshots);
    throw archiveRecoveryError(error, recovery, restorePath, archiveDir);
  }
}

function makeArchivedSkill(
  skill: InstalledSkill,
  archiveId: string,
  lockKey: string | null,
  lockEntry: SkillLockEntry | null,
): ArchivedSkill {
  return {
    ...skill,
    id: archiveId,
    archiveId,
    originalSkillId: skill.id,
    archivedAt: Math.floor(Date.now() / 1000),
    lockKey,
    lockEntry,
    archivedByVersion: CLI_VERSION,
    reason: null,
  };
}

async function getWritableSchemaError(home: string | undefined): Promise<CliError | undefined> {
  try {
    assertWritableSchema(
      await readLock(home),
      await readArchiveManifest(home),
      await readExternalImports(home),
    );
    return undefined;
  } catch (error) {
    if (error instanceof CliError) {
      return error;
    }
    throw error;
  }
}

function getRestorePath(home: string | undefined, archived: ArchivedSkill): string {
  if (archived.origin !== "ssot" && archived.origin !== "agent") {
    throw new CliError(`Unsupported archive ownership '${archived.origin}'. The archive and original source were preserved.`);
  }
  if (archived.homePath) {
    return archived.homePath;
  }

  if (archived.origin === "ssot") {
    return path.join(getPaths(home).agentsSkillsDir, archived.directory);
  }

  throw new CliError("Archive does not record the original agent home. The archive was preserved; restore its files manually rather than guessing a destination.");
}

async function rollbackArchive(
  home: string | undefined,
  skill: InstalledSkill,
  homePath: string,
  archiveDir: string,
  moved: boolean,
  removedAgents: string[],
  snapshots: Awaited<ReturnType<typeof snapshotFile>>[],
): Promise<string[]> {
  const failures: string[] = [];
  if (moved) {
    await restoreMovedSkill(archiveDir, homePath).catch(error => failures.push(`${archiveDir}: ${messageFromError(error)}`));
  }

  for (const agent of removedAgents) {
    const agentDir = getAgentSkillsDir(home, agent);
    if (agentDir) {
      const linkPath = path.join(agentDir, agentLinkName(skill.directory));
      await createAgentLink(linkPath, homePath).catch(error => failures.push(`${linkPath}: ${messageFromError(error)}`));
    }
  }

  return failures.concat(await restoreArchiveSnapshots(snapshots));
}

async function rollbackRestore(
  home: string | undefined,
  archived: ArchivedSkill,
  archiveDir: string,
  restorePath: string,
  moved: boolean,
  restoredAgents: string[],
  snapshots: Awaited<ReturnType<typeof snapshotFile>>[],
): Promise<string[]> {
  const failures: string[] = [];
  for (const agent of restoredAgents) {
    const agentDir = getAgentSkillsDir(home, agent);
    if (agentDir) {
      const linkPath = path.join(agentDir, agentLinkName(archived.directory));
      await removeAgentLink(linkPath, restorePath).catch(error => failures.push(`${linkPath}: ${messageFromError(error)}`));
    }
  }

  if (moved) {
    await restoreMovedSkill(restorePath, archiveDir).catch(error => failures.push(`${restorePath}: ${messageFromError(error)}`));
  }

  return failures.concat(await restoreArchiveSnapshots(snapshots));
}

async function restoreMovedSkill(from: string, to: string): Promise<void> {
  if (await pathExists(to)) throw new CliError(`Recovery destination already exists: ${to}`);
  await movePath(from, to);
}

async function restoreArchiveSnapshots(
  snapshots: Awaited<ReturnType<typeof snapshotFile>>[],
): Promise<string[]> {
  const results = await Promise.allSettled(snapshots.map(restoreSnapshot));
  return results.flatMap((result, index) =>
    result.status === "rejected"
      ? [`${snapshots[index]!.path}: ${messageFromError(result.reason)}`]
      : [],
  );
}

function archiveRecoveryError(
  error: unknown,
  failures: string[],
  homePath: string,
  archiveDir: string,
): unknown {
  if (!failures.length) return error;
  return new CliError(
    `${messageFromError(error)}. Recovery incomplete: ${failures.join("; ")}. Check the skill at ${homePath} or ${archiveDir}.`,
  );
}

function validateSimpleId(value: string, label: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(value)) {
    throw new CliError(`Invalid ${label}`);
  }
}

export function enabledAgentIds(skill: InstalledSkill | ArchivedSkill): string[] {
  return Object.keys(skill.apps).filter((id) => skill.apps[id]);
}
