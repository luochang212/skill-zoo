import { act, renderHook, waitFor } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryWrapper } from "@/test/utils";
import lifecycleFixture from "../../fixtures/local-protocol/agent-lifecycle-v1-committed.json";
import {
  getVisibleAgentsOrDefault,
  mergeAgentOrder,
  normalizeAgentOrder,
  parseAgentOrder,
  useVisibleAgentOrder,
  useShowNonSsot,
  useAgentOrder,
  useCloseToTray,
  usePluginsDiscoveryEnabled,
  useSkillUsageAgent,
  useUpdateAgentPreferences,
  useUpdateCloseToTray,
} from "./useSettings";

vi.mock("@tauri-apps/api/core");

describe("shared settings", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("shares a single IPC read across all settings selectors", async () => {
    vi.mocked(invoke).mockResolvedValue({
      agent_order: '["codex"]',
      close_to_tray: "true",
      show_non_ssot: "false",
      skill_usage_agent: "opencode",
      plugins_discovery_enabled: "true",
    });
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => [
        useAgentOrder().data,
        useCloseToTray().data,
        useShowNonSsot().data,
        useSkillUsageAgent().data,
        usePluginsDiscoveryEnabled().data,
      ],
      { wrapper },
    );
    await waitFor(() => expect(result.current).toEqual([["codex"], true, false, "opencode", true]));
    expect(invoke).toHaveBeenCalledExactlyOnceWith("get_settings");
  });

  it("rolls back only agent order when another setting was saved during a failed reorder", async () => {
    let rejectOrder!: (error: Error) => void;
    const pending = new Promise((_, reject) => {
      rejectOrder = reject;
    });
    let loaded = false;
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "update_agent_preferences") return pending;
      if (command === "update_setting") return;
      if (command !== "get_settings" || loaded) throw new Error("offline");
      loaded = true;
      return { agent_order: '["codex"]' };
    });
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(
      () => ({
        order: useAgentOrder().data,
        tray: useCloseToTray().data,
        reorder: useUpdateAgentPreferences(),
        toggle: useUpdateCloseToTray(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.order).toEqual(["codex"]));
    act(() => result.current.reorder.mutate({ visibleAgents: {}, agentOrder: ["cursor"] }));
    await waitFor(() => expect(result.current.order).toEqual(["cursor"]));
    await act(() => result.current.toggle.mutateAsync(true));
    await act(async () => rejectOrder(new Error("save failed")));
    await waitFor(() => expect(result.current.order).toEqual(["codex"]));
    expect(result.current.tray).toBe(true);
  });
});

describe("non-SSOT visibility upgrades", () => {
  beforeEach(() => vi.mocked(invoke).mockReset());

  it.each([
    [{}, true],
    [{ hide_non_ssot: "true" }, false],
    [{ hide_non_ssot: "false" }, true],
    [{ show_non_ssot: "false", hide_non_ssot: "false" }, false],
    [{ show_non_ssot: "true", hide_non_ssot: "true" }, true],
    [JSON.parse(lifecycleFixture.before["settings.json"]).values, false],
    [JSON.parse(lifecycleFixture.after["settings.json"]).values, true],
  ])("preserves the effective visibility for %j", async (settings, expected) => {
    vi.mocked(invoke).mockResolvedValue(settings);
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(useShowNonSsot, { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe(expected);
    expect(invoke).not.toHaveBeenCalledWith("update_setting", expect.anything());
  });
});

const agentConfigs = [
  { id: "claude-code", label: "Claude Code", skillsSubdir: ".claude" },
  { id: "codex", label: "Codex", skillsSubdir: ".codex" },
  { id: "cursor", label: "Cursor", skillsSubdir: ".cursor" },
  { id: "gemini", label: "Gemini", skillsSubdir: ".gemini" },
];

describe("agent order settings", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("parses valid agent order settings and ignores invalid values", () => {
    expect(parseAgentOrder('["codex","claude-code"]')).toEqual(["codex", "claude-code"]);
    expect(parseAgentOrder('{"codex":true}')).toEqual([]);
    expect(parseAgentOrder("not json")).toEqual([]);
    expect(parseAgentOrder(undefined)).toEqual([]);
  });

  it("merges user order with known agents and appends new agents", () => {
    expect(
      mergeAgentOrder(
        ["codex", "unknown", "codex", "claude-code"],
        ["claude-code", "codex", "cursor"],
      ),
    ).toEqual(["codex", "claude-code", "cursor"]);
  });

  it("normalizes visible agents before hidden agents", () => {
    expect(
      normalizeAgentOrder(
        ["codex", "cursor", "claude-code"],
        ["claude-code", "codex", "cursor", "gemini"],
        { "claude-code": true, codex: false, cursor: true, gemini: false },
      ),
    ).toEqual(["cursor", "claude-code", "codex", "gemini"]);
  });

  it("uses a stable default visible-agent map while data is loading", () => {
    const first = getVisibleAgentsOrDefault(undefined);
    const second = getVisibleAgentsOrDefault(undefined);

    expect(first).toBe(second);
    expect(first["claude-code"]).toBeUndefined();
    expect(first["claude-code"] !== false).toBe(true);
  });

  it("uses saved order before applying visible-agent filtering", async () => {
    vi.mocked(invoke).mockImplementation((command) => {
      switch (command) {
        case "get_agent_configs":
          return Promise.resolve(agentConfigs);
        case "get_visible_agents":
          return Promise.resolve({
            "claude-code": true,
            codex: true,
            cursor: true,
            gemini: false,
          });
        case "get_settings":
          return Promise.resolve({
            agent_order: JSON.stringify(["cursor", "codex"]),
          });
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });
    const { wrapper } = createQueryWrapper();

    const { result } = renderHook(() => useVisibleAgentOrder(), { wrapper });

    await waitFor(() => {
      expect(result.current).toEqual(["cursor", "codex", "claude-code"]);
    });
  });
});
