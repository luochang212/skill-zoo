export interface AgentConfig {
  id: string;
  label: string;
  skillsSubdir: string;
  skillsDir?: string;
}

export const AGENTS: AgentConfig[] = [
  { id: "claude-code", label: "Claude Code", skillsSubdir: ".claude" },
  { id: "codex", label: "Codex", skillsSubdir: ".codex" },
  { id: "gemini", label: "Gemini", skillsSubdir: ".gemini" },
  { id: "opencode", label: "OpenCode", skillsSubdir: ".opencode" },
  { id: "cursor", label: "Cursor", skillsSubdir: ".cursor" },
  { id: "trae", label: "Trae", skillsSubdir: ".trae" },
  { id: "trae-cn", label: "Trae CN", skillsSubdir: ".trae-cn" },
  { id: "hermes", label: "Hermes", skillsSubdir: ".hermes" },
  { id: "openclaw", label: "OpenClaw", skillsSubdir: ".openclaw" },
  { id: "workbuddy", label: "WorkBuddy", skillsSubdir: ".workbuddy" },
  { id: "qoder-cn", label: "Qoder CN", skillsSubdir: ".qoder-cn" },
  { id: "qoderworkcn", label: "QoderWork CN", skillsSubdir: ".qoderworkcn" },
  { id: "windsurf", label: "Windsurf", skillsSubdir: ".windsurf" },
  { id: "codebuddy", label: "CodeBuddy", skillsSubdir: ".codebuddy" },
  { id: "qwen-code", label: "Qwen Code", skillsSubdir: ".qwen" },
  { id: "qoder", label: "Qoder", skillsSubdir: ".qoder" },
  { id: "kilo", label: "Kilo Code", skillsSubdir: ".kilocode" },
  { id: "antigravity", label: "Antigravity", skillsSubdir: ".gemini/antigravity" },
  { id: "grok", label: "Grok Build", skillsSubdir: ".grok" },
  { id: "pi", label: "Pi", skillsSubdir: ".pi/agent" },
  { id: "kimi-code", label: "Kimi Code", skillsSubdir: ".kimi-code" },
  { id: "dsh", label: "DeepSeek Harness", skillsSubdir: ".dsh" },
  { id: "zcode", label: "ZCode", skillsSubdir: ".zcode" },
  { id: "minimax-code", label: "MiniMax Code", skillsSubdir: ".minimax" },
  { id: "doubao-work", label: "豆包工作", skillsSubdir: "DoubaoWork" },
];

export const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "__pycache__"]);
