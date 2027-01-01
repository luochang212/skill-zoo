import { promises as fs } from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import YAML from "yaml";
import { SKIP_DIRS } from "./agents.js";
import { agentLinkName, getAllAgentPaths, getPaths, type AgentPathInfo } from "./paths.js";
import { readExternalImports, readLock, readMetadata, writeCache } from "./store.js";
import type {
  InstalledSkill,
  SkillApps,
  SkillCacheEntry,
  SkillLock,
  SkillLockEntry,
  SkillOrigin,
} from "./types.js";
import {
  isSymlinkOrJunction,
  lstatSafe,
  normalizePath,
  pathExists,
  pathsEqual,
} from "../lib/io.js";

interface ParsedSkillMd {
  name: string;
  description?: string | null;
}

type ScannedSkill = SkillCacheEntry & { apps: SkillApps };

export async function scanInstalledSkills(home?: string): Promise<InstalledSkill[]> {
  return withMetadata(home, await scanCacheEntries(home));
}

export async function rebuildCache(home?: string): Promise<InstalledSkill[]> {
  const skills = await scanCacheEntries(home);
  const installed = await withMetadata(home, skills);
  await writeCache(home, { skills });
  return installed;
}

async function withMetadata(home: string | undefined, skills: ScannedSkill[]): Promise<InstalledSkill[]> {
  const metadata = await readMetadata(home);
  return skills.map((skill) => {
    const { starred, isMine } = metadata.entries[skill.id] ?? { starred: false, isMine: false };
    return { ...skill, starred, isMine };
  });
}

export async function scanCacheEntries(home?: string): Promise<ScannedSkill[]> {
  const paths = getPaths(home);
  const lock = await readLock(home).catch(() => undefined);
  const seenIds = new Set<string>();
  const entries: ScannedSkill[] = [];

  const roots = getAllAgentPaths(home);
  const agents = roots.filter((root) => root.agent !== "ssot");
  for (const root of roots) {
    if (!(await pathExists(root.path))) continue;
    if (root.agent !== "ssot" && await pathsEqual(paths.agentsSkillsDir, root.path)) continue;
    await scanDirRecursive(agents, root.path, root, lock, seenIds, entries);
  }
  await scanExternalImports(home, agents, seenIds, entries);
  const externalHomes = new Set(entries.filter((e) => e.origin === "external").map((e) => e.homePath));
  if (externalHomes.size === 0) return entries;
  const externalIdentities = new Set(await Promise.all([...externalHomes].map((home) => directoryIdentity(home ?? undefined))));
  externalIdentities.delete(undefined);
  const result: ScannedSkill[] = [];
  for (const entry of entries) {
    if (entry.origin === "external" || (!externalHomes.has(entry.homePath) && !externalIdentities.has(await directoryIdentity(entry.homePath ?? undefined)))) result.push(entry);
  }
  return result;

}

async function scanExternalImports(
  home: string | undefined,
  agents: AgentPathInfo[],
  seenIds: Set<string>,
  entries: ScannedSkill[],
): Promise<void> {
  const imports = await readExternalImports(home).catch(() => undefined);
  const sources = Object.values(imports?.imports ?? {});
  if (!sources.length) return;
  const identities = await Promise.all(agents.map(async ({ agent, path }) => ({
    agent,
    key: await directoryIdentity(path),
  })));
  for (const entry of sources) {
    const skillMd = path.join(entry.sourcePath, "SKILL.md");
    if (!(await pathExists(skillMd))) {
      continue;
    }
    const physicalParents = new Set<string>();
    let parent = entry.sourcePath;
    while (true) {
      const key = await directoryIdentity(parent); if (key) physicalParents.add(key);
      const next = path.dirname(parent); if (next === parent) break; parent = next;
    }
    const physicalApps: SkillApps = {};
    for (const { agent, key } of identities) {
      if (key && physicalParents.has(key)) physicalApps[agent] = true;
    }
    const dirName = path.basename(entry.sourcePath);
    const parsed = await parseSkillMd(skillMd, dirName);
    const yamlName = parsed.name === dirName ? null : parsed.name;
    if (seenIds.has(entry.id)) {
      continue;
    }
    seenIds.add(entry.id);
    entries.push({
      id: entry.id,
      name: dirName,
      yamlName,
      description: parsed.description ?? null,
      directory: entry.directory,
      repoOwner: null,
      repoName: null,
      sourceUrl: null,
      origin: "external",
      homePath: normalizePath(entry.sourcePath),
      contentHash: await computeContentHash(entry.sourcePath),
      homeAgent: null,
      apps: { ...(await detectAgents(agents, entry.directory, entry.sourcePath)), ...physicalApps },
      installedAt: entry.importedAt,
      updatedAt: entry.updatedAt,
    });
  }
}

async function scanDirRecursive(
  agents: AgentPathInfo[],
  dir: string,
  root: AgentPathInfo,
  lock: SkillLock | undefined,
  seenIds: Set<string>,
  entries: ScannedSkill[],
): Promise<void> {
  const isSsot = root.agent === "ssot";
  let dirEntries: string[];
  try {
    dirEntries = await fs.readdir(dir);
  } catch {
    return;
  }

  for (const entryName of dirEntries) {
    const entryPath = path.join(dir, entryName);
    const stat = await lstatSafe(entryPath);
    if (!stat?.isDirectory()) {
      continue;
    }

    const isTempDir =
      entryName.startsWith(".") &&
      [".install.", ".update.", ".backup."].some((marker) => entryName.includes(marker));
    if (SKIP_DIRS.has(entryName) || isTempDir) {
      continue;
    }

    const skillMd = path.join(entryPath, "SKILL.md");
    if (await pathExists(skillMd)) {
      const relativeDir = normalizePath(path.relative(root.path, entryPath) || entryName);
      const lockEntry = isSsot ? lock?.skills[relativeDir] : undefined;
      const { repoOwner, repoName, sourceUrl } = repoInfoFromLock(lockEntry);
      const parsed = await parseSkillMd(skillMd, entryName);
      const yamlName = parsed.name === entryName ? null : parsed.name;
      const origin: SkillOrigin = isSsot ? "ssot" : "agent";
      const id = makeSkillId(origin, relativeDir, root.agent);

      if (seenIds.has(id)) {
        continue;
      }
      seenIds.add(id);

      const homePath = normalizePath(entryPath);
      const now = Math.floor(Date.now() / 1000);
      const [installedAt, updatedAt] = await resolveTimestamps(lockEntry, homePath, now);
      const apps = await detectAgents(agents, relativeDir, homePath);

      entries.push({
        id,
        name: entryName,
        yamlName,
        description: parsed.description ?? null,
        directory: relativeDir,
        repoOwner,
        repoName,
        sourceUrl,
        origin,
        homePath,
        contentHash: await computeContentHash(homePath),
        homeAgent: isSsot ? null : agents.find((agent) => isInsideRoot(homePath, agent.path))?.agent ?? null,
        apps,
        installedAt,
        updatedAt,
      });
    } else {
      await scanDirRecursive(agents, entryPath, root, lock, seenIds, entries);
    }
  }
}

export function makeSkillId(
  origin: SkillOrigin,
  directory: string,
  agentId?: string,
): string {
  if (origin === "ssot") {
    return `ssot:${directory}`;
  }

  if (origin === "external") {
    return directory.startsWith("external:") ? directory : `external:${directory}`;
  }

  if (!agentId) {
    throw new Error("non-ssot skill must have an agent id");
  }
  return `agent:${agentId}:${directory}`;
}

export async function computeContentHash(root: string): Promise<string | null> {
  const stat = await lstatSafe(root);
  if (!stat?.isDirectory()) {
    return null;
  }

  const files: string[] = [];
  if (!(await collectFiles(root, root, 0, files))) {
    return null;
  }
  if (files.length === 0) {
    return null;
  }

  files.sort(comparePathComponents);
  const hasher = crypto.createHash("sha256");
  for (const relativePath of files) {
    hasher.update(relativePath);
    hasher.update("\0");
    try {
      hasher.update(await fs.readFile(path.join(root, relativePath)));
    } catch {
      continue;
    }
    hasher.update("\0");
  }

  return hasher.digest("hex");
}

function comparePathComponents(left: string, right: string): number {
  const leftParts = left.split(path.sep);
  const rightParts = right.split(path.sep);
  const shared = Math.min(leftParts.length, rightParts.length);
  for (let index = 0; index < shared; index += 1) {
    const compared = compareByCodePoints(leftParts[index]!, rightParts[index]!);
    if (compared !== 0) {
      return compared;
    }
  }
  return leftParts.length - rightParts.length;
}

function compareByCodePoints(left: string, right: string): number {
  const a = Array.from(left);
  const b = Array.from(right);
  const shared = Math.min(a.length, b.length);
  for (let index = 0; index < shared; index += 1) {
    const x = a[index]!.codePointAt(0)!;
    const y = b[index]!.codePointAt(0)!;
    if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return a.length - b.length;
}

async function collectFiles(dir: string, root: string, depth: number, files: string[]): Promise<boolean> {
  if (depth > 20) {
    return false;
  }
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return true;
  }

  for (const entry of entries) {
    const entryPath = path.join(dir, entry);
    const stat = await lstatSafe(entryPath);
    if (!stat) {
      continue;
    }

    if (stat.isSymbolicLink()) {
      const targetStat = await fs.stat(entryPath).catch(() => undefined);
      if (targetStat?.isFile()) {
        files.push(path.relative(root, entryPath));
      }
      continue;
    }

    if (stat.isDirectory()) {
      if (SKIP_DIRS.has(entry)) {
        continue;
      }
      if (!(await collectFiles(entryPath, root, depth + 1, files))) {
        return false;
      }
    } else if (stat.isFile()) {
      files.push(path.relative(root, entryPath));
    }
  }
  return true;
}

export async function parseSkillMd(skillMdPath: string, fallbackName: string): Promise<ParsedSkillMd> {
  const content = await fs.readFile(skillMdPath, "utf8");
  let name = fallbackName;
  let description: string | null = null;
  const frontmatter = extractFrontmatter(content);

  if (frontmatter) {
    try {
      const meta = YAML.parse(frontmatter) as Record<string, unknown> | null;
      if (meta && Object.hasOwn(meta, "name")) {
        name = stripAnsi(yamlValueToString(meta.name));
      }
      if (meta && Object.hasOwn(meta, "description")) {
        description = yamlValueToString(meta.description);
      }
    } catch {
    }
  }

  return { name, description };
}

function extractFrontmatter(content: string): string | undefined {
  const trimmed = content.trim();
  if (!trimmed.startsWith("---")) {
    return undefined;
  }

  const body = trimmed.slice(3);
  const end = body.search(/\n---[ \t]*(?:\r?\n|$)/);
  if (end === -1) {
    return undefined;
  }

  return body.slice(0, end).trim();
}

function yamlValueToString(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

function stripAnsi(value: string): string {
  return value.replace(
    // eslint-disable-next-line no-control-regex
    /[\u001B\u009B][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[a-zA-Z\d]*)*)?\u0007)|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g,
    "",
  );
}

function repoInfoFromLock(lockEntry?: SkillLockEntry): {
  repoOwner: string | null;
  repoName: string | null;
  sourceUrl: string | null;
} {
  if (!lockEntry?.source) {
    return { repoOwner: null, repoName: null, sourceUrl: null };
  }

  const [repoOwner, repoName] = lockEntry.source.split("/");
  const sourceUrl =
    lockEntry.sourceUrl ??
    (repoOwner && repoName && (lockEntry.sourceType ?? "github") === "github"
      ? `https://github.com/${repoOwner}/${repoName}`
      : null);

  return {
    repoOwner: repoOwner ?? null,
    repoName: repoName ?? null,
    sourceUrl,
  };
}

async function resolveTimestamps(
  lockEntry: SkillLockEntry | undefined,
  homePath: string,
  now: number,
): Promise<[number, number]> {
  if (lockEntry) {
    return [
      parseRfc3339(lockEntry.installedAt) ?? now,
      parseRfc3339(lockEntry.updatedAt) ?? now,
    ];
  }

  const stat = await lstatSafe(homePath);
  return [
    stat ? Math.floor(stat.birthtimeMs / 1000) : now,
    stat ? Math.floor(stat.mtimeMs / 1000) : now,
  ];
}

function parseRfc3339(value?: string | null): number | undefined {
  if (!value) {
    return undefined;
  }

  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? undefined : Math.floor(timestamp / 1000);
}

async function detectAgents(
  agents: AgentPathInfo[],
  directory: string,
  homePath: string,
): Promise<SkillApps> {
  const apps: SkillApps = {};
  const name = agentLinkName(directory);
  for (const { agent, path: root } of agents) {
    const link = path.join(root, name);
    apps[agent] = isInsideRoot(homePath, root) ||
      ((await isSymlinkOrJunction(link)) && (await pathsEqual(link, homePath)));
  }
  return apps;
}

function isInsideRoot(candidate: string, root: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

async function directoryIdentity(directory?: string): Promise<string | undefined> {
  if (!directory) return undefined;
  try { const metadata = await fs.stat(directory, { bigint: true }); return metadata.isDirectory() ? `${metadata.dev}:${metadata.ino}` : undefined; }
  catch { return undefined; }
}
