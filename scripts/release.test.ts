import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const workflow = Bun.YAML.parse(readFileSync(".github/workflows/build.yml", "utf8"));
const step = (job: string, name: string) =>
  workflow.jobs[job].steps.find((step: { name: string }) => step.name === name).run;

for (const [current, candidate, expected] of [
  ["1.9.0", "1.10.0", "1.10.0"],
  ["1.10.0", "1.9.0", "1.10.0"],
  ["2.0.0", "2.0.0", "2.0.0"],
]) {
  test(`distribute ${candidate} over ${current}`, () => {
    const root = mkdtempSync(join(tmpdir(), "release-"));
    try {
      const run = (cmd: string, ...args: string[]) =>
        execFileSync(cmd, args, {
          cwd: root,
          env: {
            PATH: process.env.PATH,
            HOME: root,
            TAG_NAME: "v" + candidate,
            GITHUB_OUTPUT: join(root, "output"),
            GIT_CONFIG_GLOBAL: "/dev/null",
          },
          stdio: "pipe",
        });
      mkdirSync(join(root, "site/public"), { recursive: true });
      mkdirSync(join(root, "tap/Casks"), { recursive: true });
      mkdirSync(join(root, "scripts"));
      writeFileSync(
        join(root, "scripts/promote-version.sh"),
        readFileSync("scripts/promote-version.sh"),
      );
      const manifest = join(root, "site/public/version.json");
      const cask = join(root, "tap/Casks/skill-zoo.rb");
      writeFileSync(manifest, JSON.stringify({ version: "v" + current }) + "\n");
      writeFileSync(cask, `  version "${current}"\n`);
      run("git", "init", "-b", "main");
      run("git", "add", "site", "scripts");
      run(
        "git",
        "-c",
        "user.name=test",
        "-c",
        "user.email=test@example.org",
        "commit",
        "-m",
        "seed",
      );
      run("git", "clone", "--bare", ".", "origin.git");
      run("git", "remote", "add", "origin", join(root, "origin.git"));
      run("bash", "-ec", step("create-release", "Update version.json on main"));
      run(
        "bash",
        "-ec",
        step("update-homebrew", "Update cask formula")
          .replaceAll("${{ steps.shas.outputs.version }}", candidate)
          .replaceAll("${{ steps.shas.outputs.sha256 }}", "test-sha"),
      );
      if (candidate === expected) expect(readFileSync(cask, "utf8")).toContain("test-sha");
      expect(JSON.parse(readFileSync(manifest, "utf8")).version).toBe("v" + expected);
      expect(readFileSync(cask, "utf8")).toContain(`version "${expected}"`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
