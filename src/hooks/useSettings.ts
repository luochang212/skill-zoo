import { useCallback, useMemo } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { settingsApi } from "@/lib/api/settings";
import { skillsApi } from "@/lib/api/skills";
import { formatApiError } from "@/lib/api/errors";
import { useAgentConfigs } from "@/lib/agents";
import type { AgentPreferences, SkillCompanionItem, VisibleAgents } from "@/types/skills";

const VISIBLE_AGENTS_KEY = ["settings", "visibleAgents"] as const;
const SETTINGS_KEY = ["settings", "values"] as const;
export const SKILL_COMPANION_ITEMS_KEY = ["settings", "skillCompanionItems"] as const;
export const skillUsageKey = (agent: string) => ["settings", "skillUsage", agent] as const;
const EMPTY_VISIBLE_AGENTS = Object.freeze({}) as VisibleAgents;

async function readSettings() {
  const values = await settingsApi.getSettings();
  return {
    showNonSsot:
      values.show_non_ssot !== undefined
        ? values.show_non_ssot !== "false"
        : values.hide_non_ssot !== "true",
    pluginsDiscoveryEnabled: values.plugins_discovery_enabled === "true",
    closeToTray: values.close_to_tray === "true",
    skillUsageAgent: values.skill_usage_agent || "codex",
    agentOrder: parseAgentOrder(values.agent_order),
  };
}

type Settings = Awaited<ReturnType<typeof readSettings>>;

function useSettingValue<K extends keyof Settings>(key: K) {
  return useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: readSettings,
    select: (settings) => settings[key],
    staleTime: 0,
  });
}

function patchSettings(qc: QueryClient, patch: Partial<Settings>) {
  qc.setQueryData<Settings>(SETTINGS_KEY, (current) => current && { ...current, ...patch });
}

const CREDENTIAL_STATUS_KEY = ["settings", "githubCredentialStatus"] as const;
const GITHUB_TOKEN_VERIFICATION_KEY = ["settings", "githubTokenVerification"] as const;
const GITHUB_TOKEN_KEY = ["settings", "githubToken"] as const;

export function useGitHubToken(enabled: boolean) {
  return useQuery({
    queryKey: GITHUB_TOKEN_KEY,
    queryFn: settingsApi.getGitHubToken,
    enabled,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

export function useGitHubCredentialStatus() {
  return useQuery({
    queryKey: CREDENTIAL_STATUS_KEY,
    queryFn: () => settingsApi.getGitHubCredentialStatus(),
    staleTime: 0,
  });
}

export function useGitHubTokenVerification({ enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: GITHUB_TOKEN_VERIFICATION_KEY,
    queryFn: () => settingsApi.verifySavedGitHubToken(),
    staleTime: 30_000,
    enabled,
  });
}

export function useSaveGitHubToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (draft: string) => {
      const token = draft.trim();
      let verification = null;
      if (token) {
        verification = await settingsApi.verifyGitHubToken(token);
        if (!verification.authenticated) throw new Error("githubTokenVerificationFailed");
      }
      try {
        await settingsApi.saveGitHubCredentials(
          token,
          token ? (verification?.expiresAt ?? null) : null,
        );
      } catch {
        throw new Error("githubTokenSaveFailed");
      }
      return { token, verification };
    },
    onSuccess: async ({ token, verification }) => {
      await qc.cancelQueries({ queryKey: GITHUB_TOKEN_KEY });
      qc.setQueryData(GITHUB_TOKEN_KEY, token);
      qc.setQueryData(CREDENTIAL_STATUS_KEY, {
        hasToken: Boolean(token),
        expiresAt: token ? (verification?.expiresAt ?? null) : null,
      });
      if (verification) {
        qc.setQueryData(GITHUB_TOKEN_VERIFICATION_KEY, verification);
      } else {
        qc.invalidateQueries({ queryKey: GITHUB_TOKEN_VERIFICATION_KEY });
      }
      qc.invalidateQueries({ queryKey: CREDENTIAL_STATUS_KEY });
      if (verification) {
        const filters = {
          predicate: (query: { queryKey: readonly unknown[] }) =>
            query.queryKey[0] === "repos" &&
            ["metadata", "readme", "search"].includes(String(query.queryKey[1])),
        };
        await qc.cancelQueries(filters);
        void qc.invalidateQueries(filters);
      }
    },
  });
}

export function useVisibleAgents() {
  return useQuery({
    queryKey: VISIBLE_AGENTS_KEY,
    queryFn: () => settingsApi.getVisibleAgents(),
    staleTime: 0,
  });
}

export function useShowNonSsot() {
  return useSettingValue("showNonSsot");
}

export function usePluginsDiscoveryEnabled() {
  return useSettingValue("pluginsDiscoveryEnabled");
}

export function useUpdatePluginsDiscoveryEnabled() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (enabled: boolean) => {
      await settingsApi.updateSetting("plugins_discovery_enabled", enabled ? "true" : "false");
      await qc.cancelQueries({ queryKey: SETTINGS_KEY });
      patchSettings(qc, { pluginsDiscoveryEnabled: enabled });
      return skillsApi.getInstalledSkills(true);
    },
    onSuccess: async (skills) => {
      await qc.cancelQueries({ queryKey: ["skills", "installed"] });
      qc.setQueryData(["skills", "installed"], skills);
    },
    onError: (error) => {
      toast.error(formatApiError(error));
      return qc.invalidateQueries({ queryKey: SETTINGS_KEY });
    },
  });
}

export function useCloseToTray() {
  return useSettingValue("closeToTray");
}

export function useUpdateCloseToTray() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      settingsApi.updateSetting("close_to_tray", enabled ? "true" : "false"),
    onSuccess: async (_data, enabled) => {
      await qc.cancelQueries({ queryKey: SETTINGS_KEY });
      patchSettings(qc, { closeToTray: enabled });
    },
  });
}

export function useUpdateShowNonSsot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (show: boolean) =>
      settingsApi.updateSetting("show_non_ssot", show ? "true" : "false"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SETTINGS_KEY });
      qc.invalidateQueries({ queryKey: ["skills", "installed"] });
    },
  });
}

export function useSkillUsageAgent() {
  return useSettingValue("skillUsageAgent");
}

export function useUpdateSkillUsageAgent() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (agent: string) => settingsApi.updateSetting("skill_usage_agent", agent),
    onSuccess: (_data, agent) => {
      patchSettings(qc, { skillUsageAgent: agent });
      qc.invalidateQueries({ queryKey: SETTINGS_KEY });
    },
    onError: () => toast.error(t("settings.skillCompanion.usageAgentSaveFailed")),
  });
}

export function useSkillCompanionItems() {
  return useQuery({
    queryKey: SKILL_COMPANION_ITEMS_KEY,
    queryFn: () => settingsApi.getSkillCompanionItems(),
    staleTime: 0,
  });
}

export function useSaveSkillCompanionItems() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (items: SkillCompanionItem[]) => settingsApi.saveSkillCompanionItems(items),
    onSuccess: (items) => {
      qc.setQueryData(SKILL_COMPANION_ITEMS_KEY, items);
      qc.invalidateQueries({ queryKey: SKILL_COMPANION_ITEMS_KEY });
    },
    onError: () => toast.error(t("settings.skillCompanion.saveFailed")),
  });
}

export function useSkillUsage(agent: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: skillUsageKey(agent),
    queryFn: () => settingsApi.getSkillUsage(agent),
    staleTime: 0,
    refetchInterval: 30_000,
    retry: false,
    enabled,
  });
}

export function parseAgentOrder(value: string | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((agent): agent is string => typeof agent === "string");
  } catch {
    return [];
  }
}

export function mergeAgentOrder(agentOrder: string[], knownAgents: string[]): string[] {
  const known = new Set(knownAgents);
  const ordered = agentOrder.filter((agent) => known.delete(agent));
  return [...ordered, ...known];
}

export function useAgentOrder() {
  return useSettingValue("agentOrder");
}

export function normalizeAgentOrder(
  agentOrder: string[],
  knownAgents: string[],
  visibleAgents: VisibleAgents,
): string[] {
  const merged = mergeAgentOrder(agentOrder, knownAgents);
  const visible = merged.filter((agent) => visibleAgents[agent] !== false);
  const hidden = merged.filter((agent) => visibleAgents[agent] === false);
  return [...visible, ...hidden];
}

export function useUpdateAgentPreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (preferences: AgentPreferences) => settingsApi.updateAgentPreferences(preferences),
    onMutate: async (preferences) => {
      await Promise.all([
        qc.cancelQueries({ queryKey: VISIBLE_AGENTS_KEY }),
        qc.cancelQueries({ queryKey: SETTINGS_KEY }),
      ]);
      const previousVisibleAgents = qc.getQueryData<VisibleAgents>(VISIBLE_AGENTS_KEY);
      const previousAgentOrder = qc.getQueryData<Settings>(SETTINGS_KEY)?.agentOrder;
      qc.setQueryData(VISIBLE_AGENTS_KEY, preferences.visibleAgents);
      patchSettings(qc, { agentOrder: preferences.agentOrder });
      return { previousVisibleAgents, previousAgentOrder };
    },
    onSuccess: (preferences) => {
      qc.setQueryData(VISIBLE_AGENTS_KEY, preferences.visibleAgents);
      patchSettings(qc, { agentOrder: preferences.agentOrder });
    },
    onError: (_error, _preferences, context) => {
      qc.setQueryData(VISIBLE_AGENTS_KEY, context?.previousVisibleAgents);
      if (context?.previousAgentOrder)
        patchSettings(qc, { agentOrder: context.previousAgentOrder });
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: VISIBLE_AGENTS_KEY });
      qc.invalidateQueries({ queryKey: SETTINGS_KEY });
      qc.invalidateQueries({ queryKey: ["skills", "symlinks"] });
      qc.invalidateQueries({ queryKey: ["skills", "installed"] });
    },
  });
}

export function getVisibleAgentsOrDefault(data: VisibleAgents | undefined): VisibleAgents {
  return data ?? EMPTY_VISIBLE_AGENTS;
}

export function filterVisibleAgents(
  agents: string[],
  visibleAgents: VisibleAgents | undefined,
): string[] {
  const va = getVisibleAgentsOrDefault(visibleAgents);
  return agents.filter((agent) => va[agent] !== false);
}

export function useVisibleAgentOrder(): string[] {
  return useVisibleAgentOrderState().order;
}

export function useVisibleAgentOrderState() {
  const configs = useAgentConfigs();
  const visibility = useVisibleAgents();
  const agentOrder = useAgentOrder();
  const knownAgents = configs.data?.map((a) => a.id) ?? [];
  return {
    order: filterVisibleAgents(
      mergeAgentOrder(agentOrder.data ?? [], knownAgents),
      visibility.data,
    ),
    configs: configs.data,
    isLoading: configs.isLoading || visibility.isLoading || agentOrder.isLoading,
  };
}

export function useAgentPreferences({
  visibleAgents,
  agentOrder,
  knownAgents,
}: {
  visibleAgents: VisibleAgents;
  agentOrder: string[];
  knownAgents: string[];
}) {
  const { t } = useTranslation();
  const updatePreferences = useUpdateAgentPreferences();
  const mergedOrder = useMemo(
    () => mergeAgentOrder(agentOrder, knownAgents),
    [agentOrder, knownAgents],
  );
  const hiddenOrder = useMemo(
    () => mergedOrder.filter((agent) => visibleAgents[agent] === false),
    [mergedOrder, visibleAgents],
  );

  const save = useCallback(
    (nextVisibleAgents: VisibleAgents, nextAgentOrder: string[]) => {
      updatePreferences.mutate(
        { visibleAgents: nextVisibleAgents, agentOrder: nextAgentOrder },
        {
          onError: () => toast.error(t("settings.agentPaths.saveFailed")),
          onSuccess: (preferences) => {
            if (preferences.linkCleanupFailed) {
              toast.warning(t("settings.agentPaths.hiddenWithCleanupWarning"));
            }
          },
        },
      );
    },
    [updatePreferences, t],
  );

  const commitOrder = useCallback(
    (newVisibleOrder: string[]) => {
      const fullOrder = normalizeAgentOrder(
        [...newVisibleOrder, ...hiddenOrder],
        knownAgents,
        visibleAgents,
      );
      save(visibleAgents, fullOrder);
    },
    [save, hiddenOrder, knownAgents, visibleAgents],
  );

  return {
    save,
    commitOrder,
    isPending: updatePreferences.isPending,
    hiddenOrder,
  };
}

export async function invalidateAgentState(qc: QueryClient) {
  await Promise.all(
    [
      ["agents"],
      ["agentPaths"],
      ["settings"],
      ["skills"],
      ["repos", "skills"],
      ["skills.sh", "search"],
    ].map((queryKey) => qc.invalidateQueries({ queryKey })),
  );
}
