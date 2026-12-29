import { promises as fs } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { archiveSkillRefs, makeArchiveId, restoreArchiveIds } from "../src/protocol/archive.js";
import { getPaths } from "../src/protocol/paths.js";
import { rebuildCache } from "../src/protocol/scan.js";
import { readArchiveManifest, readCache, readLock, readMetadata } from "../src/protocol/store.js";
import { isSymlinkOrJunction, normalizePath, pathExists } from "../src/lib/io.js";
import { CLI_VERSION } from "../src/version.js";
import { createDirLink, makeTempHome, writeJson, writeSkill } from "./helpers.js";

const roundtripCases: Array<{
  name: string;
  origin: "ssot" | "agent";
  directory: string;
  coexistingStore: boolean;
  historicalLock?: boolean;
}> = JSON.parse(
  await fs.readFile(
    new URL("../../../fixtures/local-protocol/archive-roundtrip-cases.json", import.meta.url),
    "utf8",
  ),
);

const restoreGuardCases: Array<{ name: string; guard: string }> = JSON.parse(
  await fs.readFile(
    new URL("../../../fixtures/local-protocol/archive-restore-guard-cases.json", import.meta.url),
    "utf8",
  ),
);

describe("archive and restore", () => {
  it.each(["archive", "restore"])("reports incomplete %s rollback and where to recover", async (action) => {
    const home = await makeTempHome();
    const paths = getPaths(home);
    const source = path.join(paths.agentsSkillsDir, "demo");
    const id = "ssot:demo";
    const archiveId = makeArchiveId(id, "demo");
    const archive = path.join(paths.archiveSkillsDir, archiveId);
    await writeSkill(source, "name: demo\ndescription: Demo");
    await rebuildCache(home);
    if (action === "restore") {
      expect((await archiveSkillRefs(home, [id])).archived).toEqual([id]);
    }

    const rename = fs.rename.bind(fs);
    const failure = vi.spyOn(fs, "rename").mockImplementation(async (from, to) => {
      if (to === paths.skillsCacheFile) throw new Error("Cache unavailable");
      await rename(from, to);
    });
    try {
      const result = action === "archive"
        ? await archiveSkillRefs(home, [id])
        : await restoreArchiveIds(home, [archiveId]);
      expect(result.failed[0]?.error).toContain("Recovery incomplete");
      expect(result.failed[0]?.error).toContain(paths.skillsCacheFile);
      const preserved = action === "archive" ? source : archive;
      expect(result.failed[0]?.error).toContain(preserved);
      expect(await pathExists(path.join(preserved, "SKILL.md"))).toBe(true);
    } finally {
      failure.mockRestore();
    }
  });

  it("rejects unsupported archive ownership without touching either source", async () => {
    const cases: Array<{ name: string; origin: string; missingHome: boolean }> = JSON.parse(
      await fs.readFile(
        new URL("../../../fixtures/local-protocol/archive-unsupported-cases.json", import.meta.url),
        "utf8",
      ),
    );
    for (const scenario of cases) {
      const home = await makeTempHome();
      const paths = getPaths(home);
      const source = path.join(home, ".codex", "skills", "demo");
      await writeSkill(source, "name: demo\ndescription: Selected");
      await archiveSkillRefs(home, ["agent:codex:demo"]);
      const manifest = await readArchiveManifest(home);
      const [id, record] = Object.entries(manifest.skills)[0]!;
      const external = path.join(home, "private", "source");
      await writeSkill(external, "name: external\ndescription: Keep external source");
      Object.assign(record, {
        origin: scenario.origin,
        homePath: scenario.missingHome ? null : external,
      });
      await writeJson(paths.archiveManifestFile, manifest);
      const result = await restoreArchiveIds(home, [id]);
      expect(result.failed, scenario.name).toHaveLength(1);
      expect(
        await fs.readFile(path.join(paths.archiveSkillsDir, id, "SKILL.md"), "utf8"),
      ).toContain("Selected");
      expect(await fs.readFile(path.join(external, "SKILL.md"), "utf8")).toContain(
        "Keep external source",
      );
      expect((await readArchiveManifest(home)).skills[id]).toBeDefined();
    }
  });

  it.each(roundtripCases)(
    "preserves identity and unrelated provenance: $name",
    async (scenario) => {
      const home = await makeTempHome();
      const paths = getPaths(home);
      const root =
        scenario.origin === "ssot" ? paths.agentsSkillsDir : path.join(home, ".codex", "skills");
      const selected = path.join(root, scenario.directory);
      await writeSkill(selected, "name: demo\ndescription: Selected");
      if (scenario.coexistingStore) {
        await writeSkill(
          path.join(paths.agentsSkillsDir, "demo"),
          "name: demo\ndescription: Independent",
        );
      }
      const id = `${scenario.origin === "ssot" ? "ssot" : "agent:codex"}:${scenario.directory}`;
      const provenance = {
        source: "independent/repo",
        sourceType: "github",
        skillPath: "skills/demo",
        futureOptional: "preserve",
      };
      await writeJson(paths.agentLockFile, {
        version: 3,
        skills:
          scenario.coexistingStore || scenario.origin === "ssot"
            ? { [scenario.coexistingStore ? "demo" : scenario.directory]: provenance }
            : {},
        dismissed: {},
        futureTop: "preserve",
      });
      await writeJson(paths.metadataFile, { entries: { [id]: { starred: true, isMine: true } } });
      const scanned = await rebuildCache(home);
      if (scenario.coexistingStore) {
        expect(scanned.find(skill => skill.id === id)?.repoOwner).toBeFalsy();
      }
      const before = await readLock(home);

      const preview = await archiveSkillRefs(home, [id], { dryRun: true });
      expect(preview.failed).toEqual([]);
      if (scenario.origin === "agent") {
        expect(preview.changes).not.toContainEqual({ action: "write", path: paths.agentLockFile });
      }
      const archived = await archiveSkillRefs(home, [id]);
      expect(archived.failed).toEqual([]);
      const archiveId = makeArchiveId(id, scenario.directory);
      if (scenario.coexistingStore) {
        expect(await readLock(home)).toEqual(before);
        expect((await readArchiveManifest(home)).skills[archiveId]?.lockEntry).toBeFalsy();
      }
      if (scenario.historicalLock) {
        const manifest = await readArchiveManifest(home);
        manifest.skills[archiveId]!.lockKey = "demo";
        manifest.skills[archiveId]!.lockEntry = { ...provenance, source: "historical/repo" };
        await writeJson(paths.archiveManifestFile, manifest);
        if (scenario.origin === "ssot") {
          for (const dryRun of [true, false]) {
            const result = await restoreArchiveIds(home, [archiveId], { dryRun });
            expect(result.failed[0]?.error).toContain("installation record");
            expect(await readLock(home)).toEqual(before);
            expect(await readArchiveManifest(home)).toEqual(manifest);
            expect(await pathExists(selected)).toBe(false);
            expect(await pathExists(path.join(paths.archiveSkillsDir, archiveId, "SKILL.md"))).toBe(true);
          }
          return;
        }
      }
      const restored = await restoreArchiveIds(home, [archiveId]);
      expect(restored.failed).toEqual([]);
      expect(await readLock(home)).toEqual(before);
      expect((await readCache(home)).skills.find((skill) => skill.id === id)?.homePath).toBe(
        normalizePath(selected),
      );
      expect((await readMetadata(home)).entries[id]).toEqual({ starred: true, isMine: true });
      expect(await fs.readFile(path.join(selected, "SKILL.md"), "utf8")).toContain("Selected");
    },
  );

  it("refuses a migrated archive even when another home supplies the expected id", async () => {
    const { home, paths, skillDir, skillId } = await createInstalledSkillFixture();
    const other = await makeTempHome();
    const target = getPaths(other);
    const id = makeArchiveId(skillId, "code-audit");
    await archiveSkillRefs(home, [skillId]);
    await fs.rename(paths.appConfigDir, target.appConfigDir);
    await writeSkill(path.join(target.agentsSkillsDir, "code-audit"));
    for (const dryRun of [true, false]) {
      expect((await restoreArchiveIds(other, [id], { dryRun })).failed).toHaveLength(1);
      expect(await pathExists(skillDir)).toBe(false);
      expect(await pathExists(path.join(target.archiveSkillsDir, id, "SKILL.md"))).toBe(true);
    }
  });

  it("reserves archive and restore targets for the whole batch", async () => {
    const { home, skillId } = await createInstalledSkillFixture();
    const archiveId = makeArchiveId(skillId, "code-audit");
    for (const dryRun of [true, false]) {
      const result = await archiveSkillRefs(home, ["code-audit", skillId], { dryRun });
      expect(result.archived).toEqual([skillId]);
      expect(result.failed.map(({ ref }) => ref)).toEqual([skillId]);
    }
    for (const dryRun of [true, false]) {
      const result = await restoreArchiveIds(home, [archiveId, archiveId], { dryRun });
      expect(result.restored).toEqual([archiveId]);
      expect(result.failed.map(({ ref }) => ref)).toEqual([archiveId]);
    }
  });

  it("dry-runs archive without writing files", async () => {
    const { home, skillDir } = await createInstalledSkillFixture();

    const result = await archiveSkillRefs(home, ["code-audit"], { dryRun: true });

    expect(result.failed).toEqual([]);
    expect(result.changes.some((change) => change.action === "move")).toBe(true);
    expect(await pathExists(skillDir)).toBe(true);
    expect((await readArchiveManifest(home)).skills).toEqual({});
  });

  it("archives and restores directories, links, lockfile, metadata, manifest, and cache", async () => {
    const { home, paths, skillDir, linkPath, skillId } = await createInstalledSkillFixture();
    const archiveId = makeArchiveId(skillId, "code-audit");

    const archiveResult = await archiveSkillRefs(home, ["code-audit"]);

    expect(archiveResult.failed).toEqual([]);
    expect(archiveResult.archived).toEqual([skillId]);
    expect(await pathExists(skillDir)).toBe(false);
    expect(await pathExists(path.join(paths.archiveSkillsDir, archiveId))).toBe(true);
    expect(await pathExists(linkPath)).toBe(false);
    expect((await readArchiveManifest(home)).skills[archiveId]).toMatchObject({
      archiveId,
      originalSkillId: skillId,
      name: "code-audit",
      lockKey: "code-audit",
      archivedByVersion: CLI_VERSION,
    });
    expect((await readLock(home)).skills["code-audit"]).toBeUndefined();
    expect((await readMetadata(home)).entries[skillId]).toBeUndefined();
    expect((await readCache(home)).skills.some((skill) => skill.id === skillId)).toBe(false);

    const restoreResult = await restoreArchiveIds(home, [archiveId]);

    expect(restoreResult.failed).toEqual([]);
    expect(restoreResult.restored).toEqual([archiveId]);
    expect(await pathExists(skillDir)).toBe(true);
    expect(await isSymlinkOrJunction(linkPath)).toBe(true);
    expect((await readArchiveManifest(home)).skills[archiveId]).toBeUndefined();
    expect((await readLock(home)).skills["code-audit"]?.source).toBe("owner/repo");
    expect((await readMetadata(home)).entries[skillId]).toEqual({ starred: true, isMine: true });
    expect((await readCache(home)).skills.some((skill) => skill.id === skillId)).toBe(true);
  });

  it("refuses writes when the archive schema is newer than the CLI supports", async () => {
    const { home, paths } = await createInstalledSkillFixture();
    await writeJson(paths.archiveManifestFile, { version: 2, skills: {} });

    const result = await archiveSkillRefs(home, ["code-audit"]);

    expect(result.archived).toEqual([]);
    expect(result.changes).toEqual([]);
    expect(result.failed[0]?.error).toContain("newer than this CLI supports");
  });

  it("plans only real link changes for agent-native skills", async () => {
    const home = await makeTempHome();
    const skillDir = path.join(home, ".codex", "skills", "local");
    const claudeLink = path.join(home, ".claude", "skills", "local");
    await writeSkill(skillDir, "name: Local");
    await fs.mkdir(path.dirname(claudeLink), { recursive: true });
    await createDirLink(skillDir, claudeLink);

    const archiveResult = await archiveSkillRefs(home, ["local"], { dryRun: true });

    expect(archiveResult.failed).toEqual([]);
    expect(archiveResult.changes).toContainEqual({ action: "remove-link", path: claudeLink });
    expect(archiveResult.changes).not.toContainEqual({
      action: "remove-link",
      path: skillDir,
    });

    await archiveSkillRefs(home, ["local"]);
    const archiveId = Object.keys((await readArchiveManifest(home)).skills)[0];
    expect(archiveId).toBeDefined();

    const restoreResult = await restoreArchiveIds(home, [archiveId!], { dryRun: true });

    expect(restoreResult.failed).toEqual([]);
    expect(restoreResult.changes).toContainEqual({
      action: "create-link",
      path: claudeLink,
      target: normalizePath(skillDir),
    });
    expect(restoreResult.changes).not.toContainEqual({
      action: "create-link",
      path: skillDir,
      target: normalizePath(skillDir),
    });
  });

  it("refuses to archive external imports", async () => {
    const home = await makeTempHome();
    const paths = getPaths(home);
    const sourceDir = path.join(home, "private-skills", "demo");
    await writeSkill(sourceDir, "name: External");
    await writeJson(paths.externalImportsFile, {
      version: 1,
      imports: {
        "external:demo-a1b2c3d4": {
          id: "external:demo-a1b2c3d4",
          sourcePath: sourceDir,
          directory: "demo",
          importedAt: 100,
          updatedAt: 200,
        },
      },
    });
    await rebuildCache(home);

    const preview = await archiveSkillRefs(home, ["external:demo-a1b2c3d4"], { dryRun: true });
    const result = await archiveSkillRefs(home, ["external:demo-a1b2c3d4"]);
    expect(preview).toEqual(result);
    expect(preview.changes).toEqual([]);

    expect(result.archived).toEqual([]);
    expect(result.failed[0]?.error).toContain("External imports cannot be archived");
    expect(await pathExists(sourceDir)).toBe(true);
  });

  it("archives nested skills using flat agent link paths", async () => {
    const home = await makeTempHome();
    const paths = getPaths(home);
    const skillDir = path.join(paths.agentsSkillsDir, ".system", "openai-docs");
    const linkPath = path.join(home, ".opencode", "skills", "openai-docs");

    await writeSkill(skillDir, "name: OpenAI Docs");
    await createDirLink(skillDir, linkPath);

    const archiveResult = await archiveSkillRefs(home, ["openai-docs"], { dryRun: true });

    expect(archiveResult.failed).toEqual([]);
    expect(archiveResult.changes).toContainEqual({ action: "remove-link", path: linkPath });
    expect(archiveResult.changes).not.toContainEqual({
      action: "remove-link",
      path: path.join(home, ".opencode", "skills", ".system", "openai-docs"),
    });

    await archiveSkillRefs(home, ["openai-docs"]);
    const archiveId = Object.keys((await readArchiveManifest(home)).skills)[0];
    const restoreResult = await restoreArchiveIds(home, [archiveId!], { dryRun: true });

    expect(restoreResult.failed).toEqual([]);
    expect(restoreResult.changes).toContainEqual({
      action: "create-link",
      path: linkPath,
      target: normalizePath(skillDir),
    });
  });
  it.each(restoreGuardCases)("restore guard: $name", async ({ guard }) => {
    const home = await makeTempHome();
    const paths = getPaths(home);
    const source = path.join(home, ".codex", "skills", "demo");
    await writeSkill(source, "name: demo\ndescription: Selected");
    await archiveSkillRefs(home, ["agent:codex:demo"]);
    const [id] = Object.keys((await readArchiveManifest(home)).skills) as [string];
    const archiveDir = path.join(paths.archiveSkillsDir, id);
    if (guard === "missing-skill-md") {
      await fs.rm(path.join(archiveDir, "SKILL.md"));
    } else {
      await fs.mkdir(path.join(archiveDir, "moved"));
      await fs.rename(
        path.join(archiveDir, "SKILL.md"),
        path.join(archiveDir, "moved", "SKILL.md"),
      );
    }

    const result = await restoreArchiveIds(home, [id]);

    expect(result.failed, guard).toHaveLength(1);
    expect((await readArchiveManifest(home)).skills[id], guard).toBeDefined();
    if (guard === "identity-mismatch") {
      expect(await fs.readFile(path.join(archiveDir, "moved", "SKILL.md"), "utf8")).toContain(
        "Selected",
      );
      expect(await pathExists(source)).toBe(false);
    } else {
      expect(await pathExists(archiveDir), guard).toBe(true);
      expect(await pathExists(source), guard).toBe(false);
    }
  });

});

async function createInstalledSkillFixture() {
  const home = await makeTempHome();
  const paths = getPaths(home);
  const skillDir = path.join(paths.agentsSkillsDir, "code-audit");
  const linkPath = path.join(home, ".codex", "skills", "code-audit");
  const skillId = "ssot:code-audit";

  await writeSkill(skillDir, "name: Code Audit\ndescription: Security checks");
  await writeJson(paths.agentLockFile, {
    version: 3,
    skills: {
      "code-audit": {
        source: "owner/repo",
        sourceType: "github",
        installedAt: "2026-01-02T03:04:05Z",
        updatedAt: "2026-01-03T03:04:05Z",
      },
    },
    dismissed: {},
  });
  await writeJson(paths.metadataFile, {
    entries: {
      [skillId]: { starred: true, isMine: true },
    },
  });
  await fs.mkdir(path.dirname(linkPath), { recursive: true });
  await createDirLink(skillDir, linkPath);

  return { home, paths, skillDir, linkPath, skillId };
}
