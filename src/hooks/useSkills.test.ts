import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { resolveResource } from "@tauri-apps/api/path";
import { listen } from "@tauri-apps/api/event";
import { toast } from "sonner";
import i18n from "@/i18n";
import {
  useBanners,
  useRepoReadme,
  useRefreshRepoPanel,
  useRemoveSkill,
  useRestoreArchivedSkill,
  useSkillFileContent,
  useStarSkill,
  useUnstarSkill,
  useUpdateAllSkills,
  useUpdateSkill,
  useSkillsWatcher,
  SKILL_UPDATE_CHECK_KEY,
} from "./useSkills";
import { createQueryWrapper } from "@/test/utils";
import type { InstalledSkill } from "@/types/skills";

vi.mock("@tauri-apps/api/core");
vi.mock("@tauri-apps/api/path");
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

const mockSkills: InstalledSkill[] = [
  {
    id: "skill-1",
    name: "Test Skill",
    directory: "/path/to/skill-1",
    apps: { "claude-code": true },
    origin: "ssot",
    starred: false,
    isMine: false,
    installedAt: 1000,
    updatedAt: 2000,
  },
  {
    id: "skill-2",
    name: "Another Skill",
    directory: "/path/to/skill-2",
    apps: { "claude-code": true },
    origin: "ssot",
    starred: true,
    isMine: false,
    installedAt: 3000,
    updatedAt: 4000,
  },
];

describe("useSkillsWatcher", () => {
  it("unlistens when registration resolves after unmount", async () => {
    let resolveListen!: (unlisten: () => void) => void;
    const unlisten = vi.fn();
    vi.mocked(listen).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveListen = resolve;
        }),
    );
    const { wrapper } = createQueryWrapper();
    const { unmount } = renderHook(() => useSkillsWatcher(), { wrapper });

    unmount();
    await act(async () => {
      resolveListen(unlisten);
      await Promise.resolve();
    });

    expect(unlisten).toHaveBeenCalledOnce();
  });
});

describe("useStarSkill", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("optimistically updates starred to true before server responds", async () => {
    let resolveMutation!: () => void;
    vi.mocked(invoke).mockImplementation(
      () =>
        new Promise<void>((r) => {
          resolveMutation = r;
        }),
    );
    const { wrapper, queryClient } = createQueryWrapper();

    queryClient.setQueryData(["skills", "installed"], mockSkills);

    const { result } = renderHook(() => useStarSkill(), { wrapper });
    result.current.mutate("skill-1");

    await waitFor(() => {
      const cached = queryClient.getQueryData<InstalledSkill[]>(["skills", "installed"]);
      expect(cached?.find((s) => s.id === "skill-1")?.starred).toBe(true);
    });

    resolveMutation();
  });

  it("rolls back on error", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("Failed"));
    const { wrapper, queryClient } = createQueryWrapper();

    queryClient.setQueryData(["skills", "installed"], mockSkills);

    const { result } = renderHook(() => useStarSkill(), { wrapper });
    result.current.mutate("skill-1");

    await waitFor(() => expect(result.current.isError).toBe(true));

    const cached = queryClient.getQueryData<InstalledSkill[]>(["skills", "installed"]);
    expect(cached?.find((s) => s.id === "skill-1")?.starred).toBe(false);
  });

  it("does not invalidate installed skills after a successful metadata update", async () => {
    vi.mocked(invoke).mockResolvedValue(undefined);
    const { wrapper, queryClient } = createQueryWrapper();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    queryClient.setQueryData(["skills", "installed"], mockSkills);

    const { result } = renderHook(() => useStarSkill(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync("skill-1");
    });

    expect(invalidateSpy).not.toHaveBeenCalled();
    const cached = queryClient.getQueryData<InstalledSkill[]>(["skills", "installed"]);
    expect(cached?.find((s) => s.id === "skill-1")?.starred).toBe(true);
  });
});

describe("useUnstarSkill", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("optimistically updates starred to false before server responds", async () => {
    let resolveMutation!: () => void;
    vi.mocked(invoke).mockImplementation(
      () =>
        new Promise<void>((r) => {
          resolveMutation = r;
        }),
    );
    const { wrapper, queryClient } = createQueryWrapper();

    queryClient.setQueryData(["skills", "installed"], mockSkills);

    const { result } = renderHook(() => useUnstarSkill(), { wrapper });
    result.current.mutate("skill-2");

    await waitFor(() => {
      const cached = queryClient.getQueryData<InstalledSkill[]>(["skills", "installed"]);
      expect(cached?.find((s) => s.id === "skill-2")?.starred).toBe(false);
    });

    resolveMutation();
  });

  it("rolls back on error", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("Failed"));
    const { wrapper, queryClient } = createQueryWrapper();

    queryClient.setQueryData(["skills", "installed"], mockSkills);

    const { result } = renderHook(() => useUnstarSkill(), { wrapper });
    result.current.mutate("skill-2");

    await waitFor(() => expect(result.current.isError).toBe(true));

    const cached = queryClient.getQueryData<InstalledSkill[]>(["skills", "installed"]);
    expect(cached?.find((s) => s.id === "skill-2")?.starred).toBe(true);
  });
});

describe("useRestoreArchivedSkill", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("writes the restored skill into the installed skills cache before refetch completes", async () => {
    const restoredSkill: InstalledSkill = {
      id: "skill-3",
      name: "Restored Skill",
      directory: "restored-skill",
      apps: { "claude-code": true },
      origin: "ssot",
      starred: false,
      isMine: false,
      installedAt: 5000,
      updatedAt: 6000,
    };
    vi.mocked(invoke).mockResolvedValue({
      restored: [{ archiveId: "restored-skill-archive-id", skill: restoredSkill }],
      failed: [],
    });
    const { wrapper, queryClient } = createQueryWrapper();

    queryClient.setQueryData(["skills", "installed"], mockSkills);

    const { result } = renderHook(() => useRestoreArchivedSkill(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync("restored-skill-archive-id");
    });

    const cached = queryClient.getQueryData<InstalledSkill[]>(["skills", "installed"]);
    expect(cached?.find((s) => s.id === "skill-3")).toEqual(restoredSkill);
  });
});

describe("useUpdateSkill", () => {
  it.each([
    ["en", "Test Skill updated to the latest version"],
    ["zh", "Test Skill 已更新到最新版本"],
  ])("translates the update success message in %s", async (language, message) => {
    const previousLanguage = i18n.language;
    const success = vi.spyOn(toast, "success").mockImplementation(() => "toast-id");
    try {
      await i18n.changeLanguage(language);
      vi.mocked(invoke).mockResolvedValue({ updated: true, skill: mockSkills[0] });
      const { wrapper } = createQueryWrapper();
      const { result } = renderHook(() => useUpdateSkill(), { wrapper });
      await act(async () => {
        await result.current.mutateAsync({ skillId: "skill-1" });
      });
      expect(success).toHaveBeenCalledWith(message);
    } finally {
      success.mockRestore();
      await i18n.changeLanguage(previousLanguage);
    }
  });

  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("removes a detail-updated candidate while keeping the remaining checked updates", async () => {
    vi.mocked(invoke).mockResolvedValue({ updated: true, skill: mockSkills[0] });
    const { wrapper, queryClient } = createQueryWrapper();
    queryClient.setQueryData(SKILL_UPDATE_CHECK_KEY, {
      skills: mockSkills.map((skill) => ({ skillName: skill.directory })),
    });
    const { result } = renderHook(useUpdateSkill, { wrapper });
    await act(() => result.current.mutateAsync({ skillId: "skill-1" }));
    expect(queryClient.getQueryData(SKILL_UPDATE_CHECK_KEY)).toEqual({
      skills: [{ skillName: "/path/to/skill-2" }],
    });
  });

  it("invalidates update history even when the update fails", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("update failed"));
    const { wrapper, queryClient } = createQueryWrapper();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useUpdateSkill(), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync({ skillId: "skill-1" })).rejects.toThrow(
        "update failed",
      );
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["skills", "updateHistory"] });
  });
});

describe("useUpdateAllSkills", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("refreshes content, installed skills and history once after a batch update", async () => {
    vi.mocked(invoke).mockResolvedValue({ updated: [], skippedDrifted: [] });
    const { wrapper, queryClient } = createQueryWrapper();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(useUpdateAllSkills, { wrapper });
    await act(() => result.current.mutateAsync(undefined));
    expect(invalidate).toHaveBeenCalledTimes(3);
    for (const key of ["installed", "content", "updateHistory"]) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["skills", key] });
    }
  });

  it("invalidates update history even when the batch update fails", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("batch update failed"));
    const { wrapper, queryClient } = createQueryWrapper();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useUpdateAllSkills(), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync(undefined)).rejects.toThrow("batch update failed");
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["skills", "updateHistory"] });
  });
});

describe("useRemoveSkill", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("invalidates external imports because remove can unregister external skills", async () => {
    vi.mocked(invoke).mockResolvedValue({ removed: ["external:demo"], failed: [] });
    const { wrapper, queryClient } = createQueryWrapper();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useRemoveSkill(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync("external:demo");
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["skills", "externalImports"] });
  });
});

describe("useRepoReadme", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("requests the default README when the repository branch is unknown", async () => {
    vi.mocked(invoke).mockResolvedValue("# README");
    const { wrapper } = createQueryWrapper();
    renderHook(() => useRepoReadme("owner", "repo", undefined), { wrapper });

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("get_repo_readme", {
        owner: "owner",
        name: "repo",
        branch: undefined,
        force: undefined,
      }),
    );
  });
});

describe("useRefreshRepoPanel", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
  });

  it("does not turn metadata defaultBranch into an explicit README branch", async () => {
    vi.mocked(invoke).mockImplementation((command) => {
      if (command === "get_repo_metadata") {
        return Promise.resolve({ owner: "owner", name: "repo", defaultBranch: "master" });
      }
      if (command === "get_repo_readme") {
        return Promise.resolve("# README");
      }
      return Promise.resolve(undefined);
    });
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useRefreshRepoPanel("owner", "repo", undefined), {
      wrapper,
    });

    await act(async () => {
      await result.current.mutateAsync();
    });

    expect(invoke).toHaveBeenCalledWith("get_repo_metadata", {
      owner: "owner",
      name: "repo",
      force: true,
    });
    expect(invoke).toHaveBeenCalledWith("get_repo_readme", {
      owner: "owner",
      name: "repo",
      branch: undefined,
      force: true,
    });
  });
});

describe("useSkillFileContent", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockResolvedValue("# file content");
  });

  it("scopes the query key by skill id for same-named files", async () => {
    const { wrapper, queryClient } = createQueryWrapper();
    renderHook(() => useSkillFileContent("skill-a", "README.md"), { wrapper });
    renderHook(() => useSkillFileContent("skill-b", "README.md"), { wrapper });

    const keys = queryClient
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey);
    expect(keys).toContainEqual(["skills", "file", "skill-a", "README.md"]);
    expect(keys).toContainEqual(["skills", "file", "skill-b", "README.md"]);
  });
});

describe("useBanners", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
    vi.mocked(resolveResource).mockReset();
    vi.mocked(convertFileSrc).mockReset();
  });

  it("resolves resource paths into webview asset urls", async () => {
    vi.mocked(invoke).mockResolvedValue([
      {
        image: "banners/banner1.webp",
        title: "DeepSeek Harness",
        subtitle: "Everything is a plugin",
      },
    ]);
    vi.mocked(resolveResource).mockResolvedValue("/res/banners/banner1.webp");
    vi.mocked(convertFileSrc).mockImplementation((path) => path);
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useBanners(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0]?.imageUrl).toBe("/res/banners/banner1.webp");
  });

  it("keeps the banner with an empty url when resource resolution fails", async () => {
    vi.mocked(invoke).mockResolvedValue([
      {
        image: "banners/banner1.webp",
        title: "DeepSeek Harness",
        subtitle: "Everything is a plugin",
      },
    ]);
    vi.mocked(resolveResource).mockRejectedValue(new Error("missing resource"));
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useBanners(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0]?.imageUrl).toBe("");
  });
});
