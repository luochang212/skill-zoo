import "@/i18n";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SkillHero } from "./SkillHero";
import type { InstalledSkill } from "@/types/skills";

vi.mock("@/lib/agents", () => ({
  useAgentConfigs: () => ({
    data: [
      { id: "claude-code", label: "Claude Code", skillsSubdir: "skills" },
      { id: "codex", label: "Codex", skillsSubdir: "skills" },
    ],
  }),
  getAgentColor: () => ({
    bg: "bg-muted",
    text: "text-foreground",
    darkBg: "dark:bg-muted",
    darkText: "dark:text-foreground",
  }),
  getAgentLabel: (agent: string) =>
    agent === "claude-code" ? "Claude Code" : agent === "codex" ? "Codex" : agent,
}));

vi.mock("@/hooks/useSettings", () => ({
  useVisibleAgentOrder: () => ["claude-code", "Cursor", "Pi", "Hermes", "Gemini"],
}));

function skill(overrides: Partial<InstalledSkill>): InstalledSkill {
  return {
    id: "shared-skill",
    name: "Shared Skill",
    directory: "shared-skill",
    apps: { "claude-code": true, codex: true },
    origin: "ssot",
    installedAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe("SkillHero", () => {
  const linked = skill({
    apps: { "claude-code": true, Cursor: true, Pi: true, Hermes: true, Gemini: true, codex: true },
  });

  it("opens agent configuration from the overflow and names only the remaining visible agents", async () => {
    const onConfigure = vi.fn();
    render(<SkillHero skill={linked} onConfigure={onConfigure} />);
    const more = screen.getByRole("button", { name: /[+]2/ });
    expect(more).toHaveAttribute("title", "Hermes, Gemini");
    await userEvent.click(more);
    expect(onConfigure).toHaveBeenCalledOnce();
  });

  it("shows all visible links as labels when configuration is unavailable", () => {
    render(<SkillHero skill={linked} />);
    expect(screen.getByText("Gemini")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Claude Code" })).not.toBeInTheDocument();
    expect(screen.queryByText("Codex")).not.toBeInTheDocument();
  });

  it("shows only visible linked agents in the local detail header", () => {
    render(<SkillHero skill={skill({})} onConfigure={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Claude Code" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Codex" })).not.toBeInTheDocument();
  });
});
