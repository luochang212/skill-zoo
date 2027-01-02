import { promises as fs } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getPaths } from "../src/protocol/paths.js";
import { readLock, readMetadata, readExternalImports } from "../src/protocol/store.js";
import { rebuildCache, scanInstalledSkills } from "../src/protocol/scan.js";
import { CliError } from "../src/lib/errors.js";
import { makeTempHome, writeSkill } from "./helpers.js";

describe("desktop-owned state file tolerance", () => {
  it("treats empty and whitespace state files as absent like the desktop", async () => {
    const home = await makeTempHome();
    const paths = getPaths(home);
    await writeSkill(path.join(paths.agentsSkillsDir, "demo"), "name: Demo");
    await fs.mkdir(path.dirname(paths.metadataFile), { recursive: true });
    await fs.writeFile(paths.metadataFile, "   \n");
    await fs.writeFile(paths.externalImportsFile, "");

    await expect(readMetadata(home)).resolves.toMatchObject({ entries: {} });
    await expect(readExternalImports(home)).resolves.toMatchObject({ imports: {} });
    await expect(scanInstalledSkills(home)).resolves.toHaveLength(1);
  });

  it.each(["agentLockFile", "externalImportsFile"] as const)("keeps the previous cache when %s cannot be parsed", async (key) => {
    const home = await makeTempHome();
    const paths = getPaths(home);
    await writeSkill(path.join(paths.agentsSkillsDir, "demo"), "name: Demo");
    await fs.mkdir(paths.appConfigDir, { recursive: true });
    await fs.writeFile(paths.skillsCacheFile, '{"skills":[]}');
    await fs.writeFile(paths[key], "{");
    await expect(rebuildCache(home)).rejects.toThrow();
    expect(await fs.readFile(paths.skillsCacheFile, "utf8")).toBe('{"skills":[]}');
  });

  it("preserves the previous cache when the skills root is not a directory", async () => {
    const home = await makeTempHome();
    const paths = getPaths(home);
    await fs.mkdir(path.dirname(paths.agentsSkillsDir), { recursive: true });
    await fs.writeFile(paths.agentsSkillsDir, "not a directory");
    await fs.mkdir(paths.appConfigDir, { recursive: true });
    await fs.writeFile(paths.skillsCacheFile, '{"skills":[{"id":"ssot:prior"}]}');
    await expect(rebuildCache(home)).rejects.toThrow();
    expect(await fs.readFile(paths.skillsCacheFile, "utf8")).toContain("ssot:prior");
  });

  it("reports a non-object lock document as a clean error instead of crashing", async () => {
    const home = await makeTempHome();
    const paths = getPaths(home);
    await fs.mkdir(path.dirname(paths.agentLockFile), { recursive: true });
    await fs.writeFile(paths.agentLockFile, "null");

    await expect(readLock(home)).rejects.toThrow(CliError);
    await expect(readLock(home)).rejects.toThrow(/not a valid document/);
  });
});
