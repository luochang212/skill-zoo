import agents from "../../../../src-tauri/catalog/agents.json" with { type: "json" };
import skipDirs from "../../../../src-tauri/catalog/skip-dirs.json" with { type: "json" };

export interface AgentConfig {
  id: string;
  label: string;
  skillsSubdir: string;
  skillsDir?: string;
}

export const AGENTS: AgentConfig[] = agents.map(({ id, label, skillsSubdir }) => ({ id, label, skillsSubdir }));
export const SKIP_DIRS = new Set(skipDirs);
