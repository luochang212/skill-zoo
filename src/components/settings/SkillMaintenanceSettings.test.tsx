import "@/i18n";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { SkillMaintenanceSettings } from "./SkillMaintenanceSettings";
import { useBackgroundSkillUpdates } from "@/hooks/useBackgroundSkillUpdates";
import { GitHubTokenSettings } from "./GitHubTokenSettings";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
}));

function BackgroundUpdates() {
  useBackgroundSkillUpdates();
  return null;
}

function renderSettings(withGitHubConnection = false) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  function Connected() {
    const [githubOpen, setGithubOpen] = useState(false);
    return (
      <>
        <SkillMaintenanceSettings onRequestGitHubTokenConfig={() => setGithubOpen(true)} />
        {withGitHubConnection && (
          <GitHubTokenSettings open={githubOpen} onOpenChange={setGithubOpen} />
        )}
      </>
    );
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <BackgroundUpdates />
      <Connected />
    </QueryClientProvider>,
  );
}

describe("SkillMaintenanceSettings", () => {
  beforeEach(async () => {
    vi.mocked(invoke).mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.warning).mockReset();
    await i18n.changeLanguage("en");
    vi.mocked(invoke).mockImplementation((command) => {
      switch (command) {
        case "get_installed_skills":
          return Promise.resolve([]);
        case "get_settings":
          return Promise.resolve({});
        case "update_setting":
          return Promise.resolve(undefined);
        case "get_github_credential_status":
          return Promise.resolve({ hasToken: false, expiresAt: null });
        case "get_cache_size":
          return Promise.resolve(1024);
        case "get_skill_update_history":
          return Promise.resolve([]);
        case "clear_download_cache":
          return Promise.reject(new Error("clear failed"));
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });
  });

  it("reports a failed manual check once", async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation((command) => {
      if (command === "get_installed_skills")
        return Promise.resolve([{ directory: "demo", origin: "ssot" }]);
      if (command === "check_skill_updates") return Promise.reject(new Error("check failed"));
      if (command === "get_cache_size") return Promise.resolve(0);
      return Promise.resolve([]);
    });
    renderSettings();
    await user.click(await screen.findByRole("button", { name: /check updates/i }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("check failed")),
    );
  });

  it("discards a check started before the selected update completed", async () => {
    const user = userEvent.setup();
    let finish!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      finish = resolve;
    });
    const checked = {
      skills: [
        {
          skillName: "demo",
          hasUpdate: true,
          currentSha: "old",
          latestSha: "new",
          repo: "owner/repo",
        },
      ],
      totalRepos: 1,
      checkedRepos: 1,
      rateLimited: false,
    };
    let checks = 0;
    vi.mocked(invoke).mockImplementation((command) => {
      if (command === "get_installed_skills")
        return Promise.resolve([{ directory: "demo", origin: "ssot" }]);
      if (command === "check_skill_updates") return checks++ ? pending : Promise.resolve(checked);
      if (command === "update_all_skills")
        return Promise.resolve({
          updated: ["demo"],
          skippedDrifted: [],
          successCount: 1,
          failCount: 0,
          errors: [],
        });
      if (command === "get_skill_update_history") return Promise.resolve([]);
      if (command === "get_cache_size") return Promise.resolve(0);
      return Promise.resolve([]);
    });
    renderSettings();
    await user.click(await screen.findByRole("button", { name: /check updates/i }));
    await user.click(await screen.findByRole("button", { name: /update manager/i }));
    await user.click(screen.getByRole("button", { name: /check updates/i }));
    await user.click(screen.getByRole("button", { name: /^update selected$/i }));
    await screen.findByText(/No checked updates are available/);
    await act(async () => {
      finish(checked);
      await pending;
    });
    await screen.findByRole("button", { name: /check updates/i });
    expect(screen.getByText(/No checked updates are available/)).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("keeps an update running after close and refreshes history when reopened", async () => {
    const user = userEvent.setup();
    let finish!: (result: unknown) => void;
    let finished = false;
    vi.mocked(invoke).mockImplementation((command) => {
      switch (command) {
        case "get_installed_skills":
          return Promise.resolve([{ id: "skill:demo", directory: "demo", origin: "ssot" }]);
        case "get_settings":
          return Promise.resolve({});
        case "get_github_credential_status":
          return Promise.resolve({ hasToken: false, expiresAt: null });
        case "get_cache_size":
          return Promise.resolve(0);
        case "check_skill_updates":
          return Promise.resolve({
            skills: [
              {
                skillName: "demo",
                hasUpdate: true,
                currentSha: "old",
                latestSha: "new",
                repo: "owner/repo",
              },
            ],
            totalRepos: 1,
            checkedRepos: 1,
            rateLimited: false,
          });
        case "get_skill_update_history":
          return Promise.resolve(
            finished
              ? [
                  {
                    id: "done",
                    startedAt: "2026-01-01T00:00:00Z",
                    finishedAt: "2026-01-01T00:01:00Z",
                    mode: "selected",
                    requestedSkills: ["demo"],
                    updatedSkills: ["demo"],
                    failedSkills: [],
                    errors: [],
                    status: "success",
                  },
                ]
              : [],
          );
        case "update_all_skills":
          return new Promise((resolve) => {
            finish = resolve;
          });
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });
    vi.mocked(toast.success).mockClear();
    renderSettings();
    await user.click(await screen.findByRole("button", { name: /check updates/i }));
    await user.click(await screen.findByRole("button", { name: /update manager/i }));
    await user.click(screen.getByRole("button", { name: /^update selected$/i }));
    await waitFor(() => expect(finish).toBeDefined());
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /check updates/i })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /update manager/i }));
    expect(screen.getByRole("button", { name: /^update selected$/i })).toBeDisabled();
    await user.keyboard("{Escape}");
    finished = true;
    act(() =>
      finish({
        skills: [],
        successCount: 1,
        failCount: 0,
        errors: [],
        updated: ["demo"],
        skippedDrifted: [],
      }),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledExactlyOnceWith("1 skill(s) updated successfully"),
    );
    await user.click(screen.getByRole("button", { name: /update manager/i }));
    await screen.findByText(/No checked updates are available/);
    await user.click(screen.getByRole("button", { name: /history/i }));
    await screen.findByText("1 updated, 0 failed");
  });

  it("keeps unfinished candidates after clean and forced updates without rechecking", async () => {
    const user = userEvent.setup();
    const names = ["clean", "edited-b", "edited-c"];
    vi.mocked(invoke).mockImplementation((command, args) => {
      switch (command) {
        case "get_installed_skills":
          return Promise.resolve(
            names.map((name) => ({ id: `ssot:${name}`, directory: name, origin: "ssot" })),
          );
        case "get_settings":
          return Promise.resolve({});
        case "get_cache_size":
          return Promise.resolve(0);
        case "get_skill_update_history":
          return Promise.resolve([]);
        case "check_skill_updates":
          return Promise.resolve({
            skills: names.map((name) => ({
              skillName: name,
              hasUpdate: true,
              currentSha: "old",
              latestSha: "new",
              repo: "owner/repo",
              locallyModified: name !== "clean",
            })),
            totalRepos: 1,
            checkedRepos: 1,
            rateLimited: false,
          });
        case "update_all_skills": {
          const updates = (args as { checkedUpdates: { skillName: string }[] }).checkedUpdates;
          return Promise.resolve({
            skills: [],
            successCount: 1,
            failCount: 0,
            errors: [],
            updated: [updates[0]!.skillName],
            skippedDrifted: [],
          });
        }
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });
    renderSettings();
    await user.click(screen.getByRole("button", { name: /check updates/i }));
    await user.click(await screen.findByRole("button", { name: /update manager/i }));
    await user.click(screen.getByRole("button", { name: /update selected/i }));
    await waitFor(() => expect(screen.queryByText("clean")).not.toBeInTheDocument());
    expect(screen.getByText("edited-b")).toBeInTheDocument();
    expect(screen.getByText("edited-c")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: /update anyway/i })[0]!);
    await user.click(screen.getByRole("button", { name: /update and overwrite/i }));
    await waitFor(() => expect(screen.queryByText("edited-b")).not.toBeInTheDocument());
    expect(screen.getByText("edited-c")).toBeInTheDocument();
    expect(
      vi.mocked(invoke).mock.calls.filter(([command]) => command === "check_skill_updates"),
    ).toHaveLength(1);
  });

  it("takes rate-limited update items to the GitHub token input on dialog close", async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation((command) => {
      switch (command) {
        case "get_installed_skills":
          return Promise.resolve([
            { id: "skill:limited", directory: "limited", origin: "ssot" },
            { id: "skill:missing", directory: "missing", origin: "ssot" },
          ]);
        case "get_settings":
          return Promise.resolve({});
        case "get_github_token":
          return Promise.resolve("");
        case "get_github_credential_status":
          return Promise.resolve({ hasToken: false, expiresAt: null });
        case "get_cache_size":
          return Promise.resolve(0);
        case "get_skill_update_history":
          return Promise.resolve([]);
        case "check_skill_updates":
          return Promise.resolve({
            skills: [
              {
                skillName: "limited",
                hasUpdate: false,
                repo: "owner/repo",
                checkErrorCode: "rateLimited",
                checkError: "Quota exhausted",
              },
              {
                skillName: "missing",
                hasUpdate: false,
                repo: "owner/other",
                checkErrorCode: "repoUnavailable",
                checkError: "Repository missing",
              },
            ],
            totalRepos: 2,
            checkedRepos: 1,
            rateLimited: true,
          });
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });
    renderSettings(true);
    await user.click(screen.getByRole("button", { name: /check updates/i }));
    await user.click(await screen.findByRole("button", { name: /update manager/i }));
    const links = await screen.findAllByRole("button", { name: "Configure GitHub Token" });
    expect(links).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Configure GitHub Token" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /update manager/i })).not.toBeInTheDocument(),
    );
    const input = await screen.findByLabelText("Personal access token");
    await waitFor(() => expect(input).toHaveFocus());
  });

  it("shows authenticated quota guidance and offers token setup only for invalid credentials", async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation((command) => {
      switch (command) {
        case "get_installed_skills":
          return Promise.resolve([
            { id: "skill:limited", directory: "limited", origin: "ssot" },
            { id: "skill:invalid", directory: "invalid", origin: "ssot" },
          ]);
        case "get_settings":
          return Promise.resolve({});
        case "get_github_credential_status":
          return Promise.resolve({ hasToken: true, expiresAt: null });
        case "get_cache_size":
          return Promise.resolve(0);
        case "get_skill_update_history":
          return Promise.resolve([]);
        case "check_skill_updates":
          return Promise.resolve({
            skills: [
              {
                skillName: "limited",
                hasUpdate: false,
                repo: "owner/repo",
                checkErrorCode: "rateLimited",
                checkError: JSON.stringify({
                  code: "rateLimited",
                  authenticated: true,
                  retryAt: 2000000000,
                }),
              },
              {
                skillName: "invalid",
                hasUpdate: false,
                repo: "owner/other",
                checkErrorCode: "githubUnauthorized",
                checkError: JSON.stringify({ code: "githubUnauthorized" }),
              },
            ],
            totalRepos: 2,
            checkedRepos: 0,
            rateLimited: true,
          });
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });
    renderSettings(true);
    await user.click(screen.getByRole("button", { name: /check updates/i }));
    await user.click(await screen.findByRole("button", { name: /update manager/i }));
    expect(await screen.findByText(/authenticated requests are rate limited/)).toHaveTextContent(
      "Try again after",
    );
    expect(screen.getByText(/invalid or revoked/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Configure GitHub Token" })).toHaveLength(1);
  });

  it("recovers the clear-cache button after clearing fails", async () => {
    const user = userEvent.setup();
    renderSettings();

    const button = await screen.findByRole("button", { name: /clear cache/i });
    await user.click(button);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not clear download cache"));
    expect(button).toBeEnabled();
  });

  it("shows the concrete update failure reason", async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation((command) => {
      switch (command) {
        case "get_installed_skills":
          return Promise.resolve([
            { id: "skill:agent-browser", directory: "agent-browser", origin: "ssot" },
          ]);
        case "get_settings":
          return Promise.resolve({});
        case "get_github_credential_status":
          return Promise.resolve({ hasToken: false, expiresAt: null });
        case "get_cache_size":
          return Promise.resolve(1024);
        case "get_skill_update_history":
          return Promise.resolve([]);
        case "check_skill_updates":
          return Promise.resolve({
            skills: [
              {
                skillName: "agent-browser",
                hasUpdate: true,
                currentSha: "old",
                latestSha: "new",
                repo: "vercel-labs/agent-browser",
              },
            ],
            totalRepos: 1,
            checkedRepos: 1,
            rateLimited: false,
          });
        case "update_all_skills":
          return Promise.resolve({
            skills: [],
            successCount: 0,
            failCount: 1,
            errors: ["agent-browser: Rate limited: vercel-labs/agent-browser"],
            updated: [],
            skippedDrifted: [],
          });
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });

    renderSettings();

    await user.click(await screen.findByRole("button", { name: /check updates/i }));
    await user.click(await screen.findByRole("button", { name: /update manager/i }));
    await user.click(await screen.findByRole("button", { name: /^update selected$/i }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Update failed: 0 updated, 1 failed: GitHub requests are temporarily rate limited. Please try again later.",
      ),
    );
  });

  it("describes update-all download failures as download failures", async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation((command) => {
      switch (command) {
        case "get_installed_skills":
          return Promise.resolve([
            { id: "skill:agent-browser", directory: "agent-browser", origin: "ssot" },
          ]);
        case "get_settings":
          return Promise.resolve({});
        case "get_github_credential_status":
          return Promise.resolve({ hasToken: false, expiresAt: null });
        case "get_cache_size":
          return Promise.resolve(1024);
        case "get_skill_update_history":
          return Promise.resolve([]);
        case "check_skill_updates":
          return Promise.resolve({
            skills: [
              {
                skillName: "agent-browser",
                hasUpdate: true,
                currentSha: "old",
                latestSha: "new",
                repo: "vercel-labs/agent-browser",
              },
            ],
            totalRepos: 1,
            checkedRepos: 1,
            rateLimited: false,
          });
        case "update_all_skills":
          return Promise.resolve({
            skills: [],
            successCount: 0,
            failCount: 1,
            errors: ["agent-browser: Download temporarily unavailable: vercel-labs/agent-browser"],
            updated: [],
            skippedDrifted: [],
          });
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });

    renderSettings();

    await user.click(await screen.findByRole("button", { name: /check updates/i }));
    await user.click(await screen.findByRole("button", { name: /update manager/i }));
    await user.click(await screen.findByRole("button", { name: /^update selected$/i }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Update failed: 0 updated, 1 failed: vercel-labs/agent-browser is temporarily unavailable. Please try again later.",
      ),
    );
  });

  it("passes checked SSOT update candidates to update all", async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation((command) => {
      switch (command) {
        case "get_installed_skills":
          return Promise.resolve([
            { id: "repo:owner/repo:ssot-skill", directory: "ssot-skill", origin: "ssot" },
            { id: "agent:codex:local-skill", directory: "local-skill", origin: "agent" },
          ]);
        case "get_settings":
          return Promise.resolve({});
        case "get_github_credential_status":
          return Promise.resolve({ hasToken: false, expiresAt: null });
        case "get_cache_size":
          return Promise.resolve(1024);
        case "get_skill_update_history":
          return Promise.resolve([]);
        case "check_skill_updates":
          return Promise.resolve({
            skills: [
              {
                skillName: "ssot-skill",
                hasUpdate: true,
                currentSha: "old-ssot",
                latestSha: "new-ssot",
                repo: "owner/repo",
              },
              {
                skillName: "local-skill",
                hasUpdate: true,
                currentSha: "old-local",
                latestSha: "new-local",
                repo: "owner/repo",
              },
            ],
            totalRepos: 1,
            checkedRepos: 1,
            rateLimited: false,
          });
        case "update_all_skills":
          return Promise.resolve({
            skills: [],
            successCount: 1,
            failCount: 0,
            errors: [],
            updated: [],
            skippedDrifted: [],
          });
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });

    renderSettings();

    await user.click(await screen.findByRole("button", { name: /check updates/i }));
    expect(screen.queryByRole("button", { name: /update all \(1\)/i })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: /update manager \(1\)/i }));
    expect(screen.queryByRole("button", { name: /^update all$/i })).not.toBeInTheDocument();
    const updateButton = await screen.findByRole("button", { name: /^update selected$/i });
    await user.click(updateButton);

    expect(invoke).toHaveBeenCalledWith("update_all_skills", {
      checkedUpdates: [
        {
          skillName: "ssot-skill",
          currentSha: "old-ssot",
          latestSha: "new-ssot",
        },
      ],
    });
  });

  it("manages update history from the update manager dialog", async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation((command, args) => {
      switch (command) {
        case "get_installed_skills":
          return Promise.resolve([]);
        case "get_settings":
          return Promise.resolve({});
        case "get_github_credential_status":
          return Promise.resolve({ hasToken: false, expiresAt: null });
        case "get_cache_size":
          return Promise.resolve(1024);
        case "get_skill_update_history":
          return Promise.resolve([
            {
              id: "history-1",
              startedAt: "2026-01-01T00:00:00Z",
              finishedAt: "2026-01-01T00:01:00Z",
              mode: "selected",
              requestedSkills: ["demo"],
              updatedSkills: ["demo"],
              failedSkills: [],
              errors: [],
              status: "success",
            },
          ]);
        case "delete_skill_update_history_record":
          expect(args).toEqual({ id: "history-1" });
          return Promise.resolve();
        case "clear_skill_update_history":
          return Promise.resolve();
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });

    renderSettings();

    await user.click(await screen.findByRole("button", { name: /update manager/i }));
    await user.click(await screen.findByRole("button", { name: /history/i }));
    await screen.findByText("1 updated, 0 failed");

    await user.click(await screen.findByRole("button", { name: /delete history record/i }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("delete_skill_update_history_record", {
        id: "history-1",
      }),
    );

    await user.click(await screen.findByRole("button", { name: /clear history/i }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("clear_skill_update_history"));
  });

  it("does not describe rate limiting as partial results when no repository was checked", async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation((command) => {
      switch (command) {
        case "get_installed_skills":
          return Promise.resolve([
            { id: "skill:agent-browser", directory: "agent-browser", origin: "ssot" },
          ]);
        case "get_settings":
          return Promise.resolve({});
        case "get_github_credential_status":
          return Promise.resolve({ hasToken: false, expiresAt: null });
        case "get_cache_size":
          return Promise.resolve(1024);
        case "get_skill_update_history":
          return Promise.resolve([]);
        case "check_skill_updates":
          return Promise.resolve({
            skills: [
              {
                skillName: "agent-browser",
                hasUpdate: false,
                currentSha: "old",
                latestSha: null,
                repo: "vercel-labs/agent-browser",
              },
            ],
            totalRepos: 1,
            checkedRepos: 0,
            rateLimited: true,
          });
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });

    renderSettings();

    await user.click(await screen.findByRole("button", { name: /check updates/i }));

    await screen.findByText("Updates could not be checked because GitHub is rate limited.");
    expect(screen.queryByText(/Only some repositories were checked/i)).not.toBeInTheDocument();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("shows update check diagnostics in the update manager", async () => {
    const user = userEvent.setup();
    vi.mocked(invoke).mockImplementation((command) => {
      switch (command) {
        case "get_installed_skills":
          return Promise.resolve([
            { id: "repo:owner/repo:missing-skill", directory: "missing-skill", origin: "ssot" },
          ]);
        case "get_settings":
          return Promise.resolve({});
        case "get_github_credential_status":
          return Promise.resolve({ hasToken: false, expiresAt: null });
        case "get_cache_size":
          return Promise.resolve(1024);
        case "get_skill_update_history":
          return Promise.resolve([]);
        case "check_skill_updates":
          return Promise.resolve({
            skills: [
              {
                skillName: "missing-skill",
                hasUpdate: false,
                currentSha: "old",
                latestSha: null,
                repo: "owner/repo",
                checkErrorCode: "missingRemotePath",
                checkError: "Skill path no longer exists in owner/repo@main: skills/missing-skill",
              },
            ],
            totalRepos: 1,
            checkedRepos: 1,
            rateLimited: false,
          });
        default:
          return Promise.reject(new Error(`Unexpected command: ${command}`));
      }
    });

    renderSettings();

    await user.click(await screen.findByRole("button", { name: /check updates/i }));

    await screen.findByText("1 skill(s) could not be checked. Open Update Manager for details.");
    await user.click(await screen.findByRole("button", { name: /update manager/i }));

    await screen.findByText("Needs attention (1)");
    await screen.findByText("missing-skill");
    await screen.findByText("Skill path no longer exists in owner/repo@main: skills/missing-skill");
    expect(await screen.findByRole("button", { name: /^update selected$/i })).toBeDisabled();
  });

  it("shows non-SSOT skills but leaves plugin discovery off by default", async () => {
    renderSettings();

    expect(
      await screen.findByRole("switch", { name: "Show skills outside the library" }),
    ).toBeChecked();
    expect(screen.getByRole("switch", { name: "Show plugin skills" })).not.toBeChecked();
  });

  it("keeps plugin discovery pending through refresh and reuses the returned skills", async () => {
    const user = userEvent.setup();
    let finish!: (value: unknown) => void;
    const refresh = new Promise((resolve) => {
      finish = resolve;
    });
    const normal = vi.mocked(invoke).getMockImplementation()!;
    vi.mocked(invoke).mockImplementation((command, args) => {
      if (command === "get_installed_skills" && (args as { force?: boolean })?.force)
        return refresh;
      return normal(command, args);
    });
    renderSettings();
    const toggle = await screen.findByRole("switch", { name: "Show plugin skills" });
    await user.click(toggle);
    expect(toggle).toBeChecked();
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("get_installed_skills", { force: true }),
    );
    expect(toggle).toBeDisabled();
    await act(async () => finish([{ id: "plugin:demo", directory: "demo", origin: "plugin" }]));
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).toBeChecked();
    expect(
      vi.mocked(invoke).mock.calls.filter(([command]) => command === "get_installed_skills"),
    ).toHaveLength(2);
  });

  it.each([false, true])(
    "immediately toggles and rolls back if saving fails (initially %s)",
    async (initial) => {
      const user = userEvent.setup();
      let rejectSave!: (reason: Error) => void;
      const save = new Promise((_, reject) => {
        rejectSave = reject;
      });
      const normal = vi.mocked(invoke).getMockImplementation()!;
      vi.mocked(invoke).mockImplementation((command, args) => {
        if (command === "get_settings")
          return Promise.resolve({ plugins_discovery_enabled: String(initial) });
        if (command === "update_setting") return save;
        return normal(command, args);
      });
      renderSettings();
      const toggle = await screen.findByRole("switch", { name: "Show plugin skills" });
      await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", String(initial)));
      await user.click(toggle);
      expect(toggle).toHaveAttribute("aria-checked", String(!initial));
      expect(toggle).toBeDisabled();
      await act(async () => rejectSave(new Error("save failed")));
      await waitFor(() => expect(toggle).toBeEnabled());
      expect(toggle).toHaveAttribute("aria-checked", String(initial));
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("save failed"));
      expect(invoke).not.toHaveBeenCalledWith("get_installed_skills", { force: true });
    },
  );

  it.each([false, true])(
    "keeps the saved preference if scanning and rereading settings fail (initially %s)",
    async (initial) => {
      const user = userEvent.setup();
      let saved = false;
      let failScan!: (reason: Error) => void;
      const scan = new Promise((_, reject) => {
        failScan = reject;
      });
      const normal = vi.mocked(invoke).getMockImplementation()!;
      vi.mocked(invoke).mockImplementation((command, args) => {
        if (command === "get_settings")
          return saved
            ? Promise.reject(new Error("settings unavailable"))
            : Promise.resolve({ plugins_discovery_enabled: String(initial) });
        if (command === "update_setting") {
          saved = true;
          return Promise.resolve(undefined);
        }
        if (command === "get_installed_skills" && (args as { force?: boolean })?.force) return scan;
        return normal(command, args);
      });
      renderSettings();
      const toggle = await screen.findByRole("switch", { name: "Show plugin skills" });
      await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", String(initial)));
      await user.click(toggle);
      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith("get_installed_skills", { force: true }),
      );
      expect(toggle).toHaveAttribute("aria-checked", String(!initial));
      expect(toggle).toBeDisabled();
      await act(async () => failScan(new Error("scan failed")));
      await waitFor(() => expect(toggle).toBeEnabled());
      expect(toggle).toHaveAttribute("aria-checked", String(!initial));
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("scan failed"));
    },
  );

  it("rereads the actual cache size after clearing", async () => {
    const user = userEvent.setup();
    let size = 1024;
    const normal = vi.mocked(invoke).getMockImplementation()!;
    vi.mocked(invoke).mockImplementation((command, args) => {
      if (command === "get_cache_size") return Promise.resolve(size);
      if (command === "clear_download_cache") {
        size = 2048;
        return Promise.resolve(1024);
      }
      return normal(command, args);
    });
    renderSettings();
    expect(await screen.findByText("(1 KB)")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /clear cache/i }));
    expect(await screen.findByText("(2 KB)")).toBeInTheDocument();
  });

  it("writes the non-SSOT preference when switched off", async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(
      await screen.findByRole("switch", { name: "Show skills outside the library" }),
    );

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("update_setting", {
        key: "show_non_ssot",
        value: "false",
      }),
    );
  });
});
