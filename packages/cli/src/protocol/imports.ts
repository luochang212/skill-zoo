import crypto from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import path from "node:path";
import { promises as fs } from "node:fs";
import { CliError, messageFromError } from "../lib/errors.js";
import {
  createAgentLink,
  agentLinkNeedsCreation,
  isSymlinkOrJunction,
  lstatSafe,
  normalizePath,
  pathExists,
  agentLinkMatches,
  pathStartsWith,
  realpathOrOriginal,
  removeAgentLink,
  restoreSnapshot,
  snapshotFile,
} from "../lib/io.js";
import { SKIP_DIRS } from "./agents.js";
import { getAgents } from "./custom-agents.js";
import { getAgentSkillsDir, getPaths, agentLinkName } from "./paths.js";
import { parseSkillMd, rebuildCache } from "./scan.js";
import {
  assertWritableSchema,
  readArchiveManifest,
  readExternalImports,
  readLock,
  writeExternalImports,
} from "./store.js";
import type { BatchFailure, Change, ExternalImportEntry, ExternalImports } from "./types.js";

export type ImportStatus = "valid" | "source-missing" | "skill-missing";

export interface ExternalImportInfo {
  id: string;
  sourcePath: string;
  directory: string;
  name: string;
  description: string | null;
  status: ImportStatus;
  linkedAgents: string[];
  importedAt: number;
  updatedAt: number;
}

export interface ExternalImportCandidate {
  sourcePath: string;
  directory: string;
  name: string;
  description: string | null;
  alreadyImported: boolean;
}

export interface ImportOptions {
  dryRun?: boolean;
}

export interface ImportAddResult {
  added: string[];
  failed: BatchFailure[];
  changes: Change[];
}

export interface ImportRemoveResult {
  removed: string[];
  failed: BatchFailure[];
  changes: Change[];
}

export interface ImportCleanResult {
  cleaned: string[];
  failed: BatchFailure[];
  changes: Change[];
}

export async function listExternalImports(home?: string): Promise<ExternalImportInfo[]> {
  const imports = await readExternalImports(home);

  const results: ExternalImportInfo[] = [];
  for (const entry of Object.values(imports.imports)) {
    const info = await buildImportInfo(home, entry);
    results.push(info);
  }

  results.sort(byStatusThenName);
  return results;
}

async function buildImportInfo(
  home: string | undefined,
  entry: ExternalImportEntry,
): Promise<ExternalImportInfo> {
  const sourcePath = entry.sourcePath;
  const sourceExists = await pathExists(sourcePath);
  const skillMdPath = path.join(sourcePath, "SKILL.md");
  const skillMdExists = sourceExists && (await pathExists(skillMdPath));

  let status: ImportStatus;
  let name: string;
  let description: string | null = null;

  if (!sourceExists) {
    status = "source-missing";
    name = path.basename(sourcePath);
  } else if (!skillMdExists) {
    status = "skill-missing";
    name = path.basename(sourcePath);
  } else {
    status = "valid";
    const parsed = await parseSkillMd(skillMdPath, path.basename(sourcePath));
    name = parsed.name === path.basename(sourcePath) ? path.basename(sourcePath) : parsed.name;
    description = parsed.description ?? null;
  }

  const linkedAgents = await detectLinkedAgents(home, entry.directory, sourcePath);

  return {
    id: entry.id,
    sourcePath: entry.sourcePath,
    directory: entry.directory,
    name,
    description,
    status,
    linkedAgents,
    importedAt: entry.importedAt,
    updatedAt: entry.updatedAt,
  };
}

async function detectLinkedAgents(
  home: string | undefined,
  directory: string,
  sourcePath: string,
): Promise<string[]> {
  const linked: string[] = [];

  for (const agent of getAgents(home)) {
    const agentDir = getAgentSkillsDir(home, agent.id);
    if (!agentDir) continue;

    const linkPath = path.join(agentDir, agentLinkName(directory));
    if (await agentLinkMatches(linkPath, sourcePath)) linked.push(agent.id);
  }
  return linked;
}

function byStatusThenName(a: ExternalImportInfo, b: ExternalImportInfo): number {
  const order: Record<ImportStatus, number> = { valid: 0, "skill-missing": 1, "source-missing": 2 };
  const diff = order[a.status] - order[b.status];
  return diff !== 0 ? diff : a.name.localeCompare(b.name);
}

export async function scanExternalImportFolder(
  home: string | undefined,
  folderPath: string,
): Promise<ExternalImportCandidate[]> {
  const root = path.resolve(folderPath);
  const stat = await lstatSafe(root);
  if (!stat?.isDirectory()) {
    throw new CliError(`Path is not a directory: ${root}`);
  }

  await assertOutsideSkillRoots(home, root);

  const imports = await readExternalImports(home);
  const knownSources = new Set<string>();
  for (const entry of Object.values(imports.imports)) {
    try {
      const resolved = path.resolve(entry.sourcePath);
      knownSources.add(resolved);
    } catch {
    }
  }

  const candidates: ExternalImportCandidate[] = [];

  const rootSkillMd = path.join(root, "SKILL.md");
  if (await pathExists(rootSkillMd)) {
    const dirName = path.basename(root);
    const parsed = await parseSkillMd(rootSkillMd, dirName);
    candidates.push({
      sourcePath: root,
      directory: dirName,
      name: parsed.name === dirName ? dirName : parsed.name,
      description: parsed.description ?? null,
      alreadyImported: knownSources.has(path.resolve(root)),
    });
  } else {
    await collectCandidates(root, root, knownSources, candidates);
  }

  candidates.sort((a, b) => a.directory.localeCompare(b.directory));
  return candidates;
}

async function collectCandidates(
  root: string,
  currentDir: string,
  knownSources: Set<string>,
  candidates: ExternalImportCandidate[],
): Promise<void> {
  const entries = await fs.readdir(currentDir, { withFileTypes: true }).catch(() => []);
  for (const dirent of entries) {
    const fullPath = path.join(currentDir, dirent.name);
    if (!dirent.isDirectory()) continue;
    if (SKIP_DIRS.has(dirent.name)) continue;
    if (await isSymlinkOrJunction(fullPath)) continue;

    const skillMdPath = path.join(fullPath, "SKILL.md");
    if (await pathExists(skillMdPath)) {
      const dirName = path.basename(fullPath);
      const parsed = await parseSkillMd(skillMdPath, dirName);
      const resolved = path.resolve(fullPath);
      candidates.push({
        sourcePath: fullPath,
        directory: path.relative(root, fullPath) || dirName,
        name: parsed.name === dirName ? dirName : parsed.name,
        description: parsed.description ?? null,
        alreadyImported: knownSources.has(resolved),
      });
    } else {
      await collectCandidates(root, fullPath, knownSources, candidates);
    }
  }
}

async function assertOutsideSkillRoots(home: string | undefined, target: string): Promise<void> {
  const paths = getPaths(home);
  const roots = [paths.agentsSkillsDir, ...getAgents(home).map((agent) => getAgentSkillsDir(home, agent.id)).filter(Boolean) as string[]];

  for (const root of roots) {
    const resolvedRoot = path.resolve(root);
    if ((await pathStartsWith(target, resolvedRoot)) || path.resolve(target) === resolvedRoot) {
      throw new CliError(
        `Path is inside a managed skill root (${resolvedRoot}). External imports must be outside agent and SSOT skill directories.`,
      );
    }
  }
}

export async function importExternalSkills(
  home: string | undefined,
  sourcePaths: string[],
  agents: string[],
  options: ImportOptions = {},
): Promise<ImportAddResult> {
  const added: string[] = [];
  const failed: BatchFailure[] = [];
  const changes: Change[] = [];

  if (sourcePaths.length === 0) {
    throw new CliError("At least one source path is required.");
  }

  if (agents.length === 0) {
    throw new CliError("At least one agent is required.");
  }

  for (const agentId of agents) {
    if (!getAgents(home).some((a) => a.id === agentId)) {
      throw new CliError(`Unknown agent: ${agentId}.`);
    }
  }

  const allAgentDirs = new Set(agents.map((id) => getAgentSkillsDir(home, id)).filter((dir) => dir != null));

  const paths = getPaths(home);
  const lock = await readLock(home);
  const manifest = await readArchiveManifest(home);
  const existingImports = await readExternalImports(home);
  assertWritableSchema(lock, manifest, existingImports);

  const resolvedToId = new Map<string, string>();
  for (const entry of Object.values(existingImports.imports)) {
    resolvedToId.set(await realpathOrOriginal(entry.sourcePath), entry.id);
  }

  const reserved = new Set<string>();
  const imported = new Set<string>();
  const createdLinks = new Map<string, string>();

  try {
    for (const sourcePath of sourcePaths) {
      const absSource = path.resolve(sourcePath);
      const canonicalSource = await realpathOrOriginal(absSource);
      if (imported.has(canonicalSource)) continue;
      const itemLinks: string[] = [];
      try {
        await validateSourceForImport(home, absSource, sourcePath);

        const importId = resolvedToId.get(canonicalSource) ?? generateImportId(absSource);
        const directory = path.basename(absSource);
        const links: string[] = [];
        for (const dir of allAgentDirs) {
          const link = path.join(dir, agentLinkName(directory));
          if (reserved.has(link)) throw new CliError(`Cannot create agent link: ${link} already reserved for another source.`);
          if (await agentLinkNeedsCreation(link, absSource)) links.push(link);
        }
        const now = Math.floor(Date.now() / 1000);
        const existingEntry = existingImports.imports[importId];

        for (const link of links) {
          if (options.dryRun || await createAgentLink(link, absSource)) itemLinks.push(link);
        }
        for (const link of itemLinks) {
          reserved.add(link);
          changes.push({ action: "create-link", path: link, target: normalizePath(absSource) });
        }

        if (existingEntry) {
          existingEntry.sourcePath = normalizePath(absSource);
          existingEntry.directory = directory;
          existingEntry.updatedAt = now;
        } else {
          existingImports.imports[importId] = {
            id: importId,
            sourcePath: normalizePath(absSource),
            directory,
            importedAt: now,
            updatedAt: now,
          };
        }
        imported.add(canonicalSource);
        if (!options.dryRun) for (const link of itemLinks) createdLinks.set(link, absSource);
        added.push(importId);
      } catch (error) {
        if (!options.dryRun) await Promise.all(itemLinks.map((link) => removeAgentLink(link, absSource)));
        failed.push({ ref: sourcePath, error: error instanceof Error ? error.message : String(error) });
      }
    }

    if (!added.length) return { added, failed, changes };
    if (!options.dryRun) {
      await publishImports(home, existingImports);
    }
  } catch (error) {
    return rollbackImport(error, Array.from(createdLinks, ([link, target]) => removeAgentLink(link, target)));
  }

  changes.push({ action: "write", path: paths.externalImportsFile });
  changes.push({ action: "write", path: paths.skillsCacheFile });

  return { added, failed, changes };
}

async function publishImports(home: string | undefined, imports: ExternalImports): Promise<void> {
  const before = await snapshotFile(getPaths(home).externalImportsFile);
  await writeExternalImports(home, imports);
  try {
    await rebuildCache(home);
  } catch (error) {
    try {
      if (!isDeepStrictEqual(await readExternalImports(home), imports)) {
        throw new CliError(`Preserved changed registry at ${before.path}`);
      }
      await restoreSnapshot(before);
    } catch (recovery) {
      throw new CliError(`${messageFromError(error)}. Recovery incomplete: ${messageFromError(recovery)}`);
    }
    throw error;
  }
}

async function rollbackImport(error: unknown, operations: Promise<unknown>[]): Promise<never> {
  const results = await Promise.allSettled(operations);
  const failures = results.flatMap((result) => result.status === "rejected" ? [messageFromError(result.reason)] : []);
  if (failures.length) throw new CliError(`${messageFromError(error)}. Recovery incomplete: ${failures.join("; ")}`);
  throw error;
}

async function validateSourceForImport(
  home: string | undefined,
  absSource: string,
  originalPath: string,
): Promise<void> {
  if (!(await pathExists(absSource))) {
    throw new CliError(`Source path does not exist: ${originalPath}`);
  }

  const stat = await lstatSafe(absSource);
  if (!stat?.isDirectory()) {
    throw new CliError(`Source path is not a directory: ${originalPath}`);
  }

  const skillMdPath = path.join(absSource, "SKILL.md");
  if (!(await pathExists(skillMdPath))) {
    throw new CliError(`No SKILL.md found at source path: ${originalPath}`);
  }

  await assertOutsideSkillRoots(home, absSource);
}

function generateImportId(sourcePath: string): string {
  const basename = path.basename(sourcePath);
  const slug = basename.replace(/[^a-zA-Z0-9_.-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "skill";
  const random = crypto.randomBytes(4).toString("hex");
  return `external:${slug}-${random}`;
}

export async function removeExternalImport(
  home: string | undefined,
  importId: string,
  options: ImportOptions = {},
): Promise<ImportRemoveResult> {
  const imports = await readExternalImports(home);
  const entry = imports.imports[importId];
  if (!entry) {
    throw new CliError(`External import not found: ${importId}`);
  }

  const lock = await readLock(home);
  const manifest = await readArchiveManifest(home);
  assertWritableSchema(lock, manifest, imports);

  const changes: Change[] = [];
  const linkedAgents = await detectLinkedAgents(home, entry.directory, entry.sourcePath);

  for (const agentId of linkedAgents) {
    const agentDir = getAgentSkillsDir(home, agentId);
    if (!agentDir) continue;
    const linkPath = path.join(agentDir, agentLinkName(entry.directory));
    changes.push({ action: "remove-link", path: linkPath });
  }
  changes.push({ action: "write", path: getPaths(home).externalImportsFile });
  changes.push({ action: "write", path: getPaths(home).skillsCacheFile });

  if (options.dryRun) {
    return {
      removed: [importId],
      failed: [],
      changes,
    };
  }

  const removedLinks: string[] = [];
  try {
    for (const agentId of linkedAgents) {
      const agentDir = getAgentSkillsDir(home, agentId);
      if (!agentDir) continue;
      const linkPath = path.join(agentDir, agentLinkName(entry.directory));
      if (await removeAgentLink(linkPath, entry.sourcePath)) {
        removedLinks.push(linkPath);
      }
    }

    delete imports.imports[importId];
    await publishImports(home, imports);
  } catch (error) {
    return rollbackImport(error, removedLinks.map((link) => createAgentLink(link, entry.sourcePath)));
  }

  return {
    removed: [importId],
    failed: [],
    changes,
  };
}

export async function cleanExternalImportLinks(
  home: string | undefined,
  importId?: string,
  options: ImportOptions = {},
): Promise<ImportCleanResult> {
  const imports = await readExternalImports(home);

  const targets: ExternalImportEntry[] = [];
  if (importId) {
    const entry = imports.imports[importId];
    if (!entry) {
      throw new CliError(`External import not found: ${importId}`);
    }
    targets.push(entry);
  } else {
    for (const entry of Object.values(imports.imports)) {
      const info = await buildImportInfo(home, entry);
      if (info.status !== "valid") {
        targets.push(entry);
      }
    }
  }

  if (targets.length === 0) {
    return { cleaned: [], failed: [], changes: [] };
  }

  const changes: Change[] = [];
  const cleaned: string[] = [];
  const failed: BatchFailure[] = [];

  for (const entry of targets) {
    const linkedAgents = await detectLinkedAgents(home, entry.directory, entry.sourcePath);
    for (const agentId of linkedAgents) {
      const agentDir = getAgentSkillsDir(home, agentId);
      if (!agentDir) continue;
      const linkPath = path.join(agentDir, agentLinkName(entry.directory));
      changes.push({ action: "remove-link", path: linkPath });
    }
    cleaned.push(entry.id);
  }

  if (changes.length === 0) {
    return { cleaned: [], failed: [], changes: [] };
  }

  if (options.dryRun) {
    return { cleaned, failed, changes };
  }

  for (const entry of targets) {
    try {
      const linkedAgents = await detectLinkedAgents(home, entry.directory, entry.sourcePath);
      for (const agentId of linkedAgents) {
        const agentDir = getAgentSkillsDir(home, agentId);
        if (!agentDir) continue;
        const linkPath = path.join(agentDir, agentLinkName(entry.directory));
        await removeAgentLink(linkPath, entry.sourcePath);
      }
    } catch (error) {
      failed.push({
        ref: entry.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { cleaned, failed, changes };
}

export function importsBatchExitCode(succeeded: unknown[], failed: unknown[]): number {
  if (failed.length > 0 && succeeded.length > 0) return 2;
  if (failed.length > 0) return 1;
  return 0;
}
