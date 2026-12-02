import "@/i18n";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import type { AgentPreferences, AgentPathInfo, VisibleAgents } from "@/types/skills";
import { AgentPathsSettings } from "./AgentPathsSettings";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function renderSettings() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AgentPathsSettings />
    </QueryClientProvider>,
  );
}

function mockAgentSettings(paths: AgentPathInfo[], visibleAgents: VisibleAgents, order: string[]) {
  vi.mocked(invoke).mockImplementation((command, args) => {
    switch (command) {
      case "get_agent_paths":
        return Promise.resolve(paths);
      case "get_visible_agents":
        return Promise.resolve(visibleAgents);
      case "get_settings":
        return Promise.resolve({ agent_order: JSON.stringify(order) });
      case "update_agent_preferences": {
        const preferences = args as Record<string, unknown>;
        return Promise.resolve({
          visibleAgents: preferences.visibleAgents,
          agentOrder: preferences.agentOrder,
        });
      }
      default:
        return Promise.reject(new Error(`Unexpected command: ${command}`));
    }
  });
}

describe("AgentPathsSettings", () => {
  beforeEach(async () => {
    vi.mocked(invoke).mockReset();
    await i18n.changeLanguage("en");
  });

  it("explains suppressed built-ins without exposing them as visibility targets", async () => {
    const id = "custom-11111111-1111-4111-a111-111111111111";
    const paths = [
      { agent: id, label: "Codex", path: "/custom/skills", exists: true },
      { agent: "codex", label: "Codex", path: "/builtin/skills", exists: true, suppressedBy: id },
      { agent: "gemini", label: "Gemini", path: "/gemini/skills", exists: false },
    ];
    mockAgentSettings(paths, { [id]: true, gemini: false }, [id, "gemini"]);
    renderSettings();
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Manage Coding Agents" }));
    expect(screen.getByRole("region", { name: "Not enabled" })).toHaveTextContent(
      /directory overlaps custom agent/,
    );
    expect(screen.getByRole("region", { name: "Not enabled" })).toHaveTextContent(
      "/builtin/skills",
    );
    expect(screen.getAllByRole("switch")).toHaveLength(2);
    expect(screen.getByText("Custom")).toBeInTheDocument();
    const edit = screen.getByRole("button", { name: "Edit Codex" });
    expect(edit).toHaveTextContent("Codex");
    expect(screen.getByText("Gemini").closest("button")).toBeNull();
    await userEvent.setup().click(edit);
    expect(await screen.findByText("Edit Custom Agent")).toBeInTheDocument();
  });

  it("sorts hidden agents by display name", async () => {
    const paths = [
      { agent: "codex", label: "Codex", path: "/codex", exists: true },
      { agent: "gemini", label: "Gemini", path: "/gemini", exists: true },
      { agent: "custom-1", label: "Alpha", path: "/alpha", exists: true },
      { agent: "cursor", label: "Cursor", path: "/cursor", exists: true },
    ];
    mockAgentSettings(paths, { codex: true, gemini: false, "custom-1": false, cursor: false }, [
      "codex",
      "gemini",
      "custom-1",
      "cursor",
    ]);
    renderSettings();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Manage Coding Agents" }));
    const hidden = screen.getByRole("button", { name: "Hidden (3)" });
    if (hidden.getAttribute("aria-expanded") === "false") await user.click(hidden);

    expect(
      screen
        .getAllByRole("switch", { checked: false })
        .map((row) => row.getAttribute("aria-label")),
    ).toEqual([
      "Toggle visibility for Alpha",
      "Toggle visibility for Cursor",
      "Toggle visibility for Gemini",
    ]);
  });

  it("shows all visible agents in the settings summary", async () => {
    const paths = Array.from({ length: 7 }, (_, index) => ({
      agent: `agent-${index + 1}`,
      label: `Agent ${index + 1}`,
      path: `/agent-${index + 1}`,
      exists: true,
    }));
    const visible = Object.fromEntries(paths.map((path) => [path.agent, true]));
    mockAgentSettings(
      paths,
      visible,
      paths.map((path) => path.agent),
    );

    renderSettings();

    expect(await screen.findByText("Agent 1")).toBeInTheDocument();
    expect(screen.getByText("Agent 5")).toBeInTheDocument();
    expect(screen.getByText("Agent 6")).toBeInTheDocument();
    expect(screen.getByText("Agent 7")).toBeInTheDocument();
  });

  it("keeps hidden agents out of the summary when visibility fails and after retry", async () => {
    const paths = [
      { agent: "codex", label: "Codex", path: "/codex", exists: true },
      { agent: "gemini", label: "Gemini", path: "/gemini", exists: true },
    ];
    mockAgentSettings(paths, { gemini: false }, []);
    const invokeSettings = vi.mocked(invoke).getMockImplementation()!;
    let attempts = 0;
    vi.mocked(invoke).mockImplementation((command, args) =>
      command === "get_visible_agents" && attempts++ === 0
        ? Promise.reject(new Error("Visibility unavailable"))
        : invokeSettings(command, args),
    );
    renderSettings();
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(screen.queryByText("Gemini")).toBeNull();
    expect(screen.getByRole("button", { name: "Manage Coding Agents" })).toBeDisabled();
    await userEvent.click(retry);
    expect(await screen.findByText("Codex")).toBeInTheDocument();
    expect(screen.queryByText("Gemini")).toBeNull();
  });

  it("does not show a temporarily visible agent while visibility is loading", async () => {
    const visibility = createDeferred<VisibleAgents>();
    const paths = [
      { agent: "codex", label: "Codex", path: "/codex", exists: true },
      { agent: "gemini", label: "Gemini", path: "/gemini", exists: true },
    ];
    mockAgentSettings(paths, {}, []);
    const invokeSettings = vi.mocked(invoke).getMockImplementation()!;
    vi.mocked(invoke).mockImplementation((command, args) =>
      command === "get_visible_agents" ? visibility.promise : invokeSettings(command, args),
    );
    renderSettings();
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("get_visible_agents"));
    expect(await screen.findByRole("status", { name: "Loading..." })).toBeInTheDocument();
    expect(screen.queryByText("Gemini")).toBeNull();
    visibility.resolve({ gemini: false });
    expect(await screen.findByText("Codex")).toBeInTheDocument();
    expect(screen.queryByText("Gemini")).toBeNull();
  });

  it("keeps loading fallbacks stable while agent settings load", async () => {
    vi.mocked(invoke).mockImplementation(() => new Promise(() => {}));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      renderSettings();
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(consoleError).not.toHaveBeenCalledWith(
        expect.stringContaining("Maximum update depth exceeded"),
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  it("appends a newly visible agent and disables controls while saving", async () => {
    const user = userEvent.setup();
    const update = createDeferred<AgentPreferences>();
    const customId = "custom-3e572935-73ca-4f2a-9b36-2cdbd6d0a689";
    const paths = [
      { agent: "claude-code", label: "Claude Code", path: "/claude", exists: true },
      { agent: "codex", label: "Codex", path: "/codex", exists: true },
      { agent: customId, label: "My Tool", path: "/custom", exists: true },
    ];
    vi.mocked(invoke).mockImplementation((command) => {
      switch (command) {
        case "get_agent_paths":
          return Promise.resolve(paths);
        case "get_visible_agents":
          return Promise.resolve({ "claude-code": true, codex: false, [customId]: true });
        case "get_settings":
          return Promise.resolve({
            agent_order: JSON.stringify(["claude-code", "codex", customId]),
          });
        case "update_agent_preferences":
          return update.promise;
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });
    renderSettings();

    await user.click(await screen.findByRole("button", { name: "Manage Coding Agents" }));
    await user.click(screen.getByRole("switch", { name: "Toggle visibility for Codex" }));

    await waitFor(() => {
      expect(
        screen.getByRole("switch", { name: "Toggle visibility for Claude Code" }),
      ).toBeDisabled();
      expect(screen.getByRole("switch", { name: "Toggle visibility for Codex" })).toBeDisabled();
    });
    expect(invoke).toHaveBeenCalledWith("update_agent_preferences", {
      visibleAgents: { "claude-code": true, codex: true, [customId]: true },
      agentOrder: ["claude-code", customId, "codex"],
    });

    await user.click(screen.getByRole("button", { name: "Edit My Tool" }));
    expect(screen.queryByText("Edit Custom Agent")).not.toBeInTheDocument();

    update.resolve({
      visibleAgents: { "claude-code": true, codex: true, [customId]: true },
      agentOrder: ["claude-code", customId, "codex"],
    });
    await user.click(await screen.findByRole("button", { name: "Edit My Tool" }));
    expect(await screen.findByText("Edit Custom Agent")).toBeInTheDocument();
  });

  it("keeps the final visible agent enabled", async () => {
    const user = userEvent.setup();
    const paths = [
      { agent: "claude-code", label: "Claude Code", path: "/claude", exists: true },
      { agent: "codex", label: "Codex", path: "/codex", exists: true },
    ];
    mockAgentSettings(paths, { "claude-code": true, codex: false }, ["claude-code", "codex"]);
    renderSettings();

    await user.click(await screen.findByRole("button", { name: "Manage Coding Agents" }));

    expect(
      screen.getByRole("switch", { name: "Toggle visibility for Claude Code" }),
    ).toBeDisabled();
  });

  it("closes the manager when the overlay is clicked", async () => {
    const user = userEvent.setup();
    const paths = [{ agent: "claude-code", label: "Claude Code", path: "/claude", exists: true }];
    mockAgentSettings(paths, { "claude-code": true }, ["claude-code"]);
    renderSettings();

    const trigger = await screen.findByRole("button", { name: "Manage Coding Agents" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog");
    const overlay = dialog.previousElementSibling;
    expect(overlay).not.toBeNull();
    await user.click(overlay as Element);

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});
