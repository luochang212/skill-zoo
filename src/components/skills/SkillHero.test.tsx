import "@/i18n";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { SkillHero } from "./SkillHero";
import { settingsApi } from "@/lib/api/settings";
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
  afterEach(() => {
    vi.useRealTimers();
  });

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

  it("copies the skill home path from the info popover", async () => {
    vi.useFakeTimers();
    const homePath = "/Users/alex/.agents/skills/shared-skill";
    const copy = vi.spyOn(settingsApi, "copyTextToClipboard").mockResolvedValue(undefined);
    const success = vi.spyOn(toast, "success");

    render(<SkillHero skill={skill({ homePath })} />);
    const info = screen
      .getAllByRole("button")
      .find((button) => button.querySelector(".lucide-circle-ellipsis"))!;
    fireEvent.mouseEnter(info);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(screen.getByText(homePath)).toBeInTheDocument();
    fireEvent.click(screen.getByTitle(homePath));
    await act(async () => {});
    expect(copy).toHaveBeenCalledWith(homePath);
    expect(success).toHaveBeenCalledWith("Path copied");
  });

  it("omits the location row when the skill has no home path", async () => {
    vi.useFakeTimers();
    render(<SkillHero skill={skill({})} />);
    const info = screen
      .getAllByRole("button")
      .find((button) => button.querySelector(".lucide-circle-ellipsis"))!;
    fireEvent.mouseEnter(info);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(screen.queryByText("Absolute Path")).not.toBeInTheDocument();
  });
});
