import { useState, useRef, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import { StarButton } from "@/components/skills/StarButton";
import { SkillAuditCard } from "@/components/skills/SkillAuditCard";
import { BackButton } from "@/components/ui/BackButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAgentConfigs, getAgentColor, getAgentLabel } from "@/lib/agents";
import { useVisibleAgentOrder } from "@/hooks/useSettings";
import { formatRelativeDate } from "@/lib/date";
import { settingsApi } from "@/lib/api/settings";

import { cn } from "@/lib/utils";
import type { InstalledSkill } from "@/types/skills";
import {
  Archive,
  ArchiveRestore,
  Check,
  Settings,
  Trash2,
  CircleArrowUp,
  FolderOpen,
  CircleEllipsis,
  Copy,
} from "lucide-react";

function getVisibleLinkedAgents(apps: Record<string, boolean>, visibleAgentOrder: string[]) {
  return visibleAgentOrder.filter((agent) => apps[agent]);
}

function parseSkillName(fullName: string) {
  const colonIndex = fullName.indexOf(":");
  if (colonIndex === -1) {
    return { namespace: null, name: fullName };
  }
  return {
    namespace: fullName.slice(0, colonIndex),
    name: fullName.slice(colonIndex + 1),
  };
}

function SkillInfoPopover({ skill }: { skill: InstalledSkill }) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const onEnter = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setVisible(true), 200);
  }, []);

  const onLeave = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setVisible(false), 150);
  }, []);

  useEffect(() => {
    if (!visible) return;
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setVisible(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [visible]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const copyHomePath = useCallback(() => {
    const homePath = skill.homePath;
    if (!homePath) return;
    settingsApi
      .copyTextToClipboard(homePath)
      .then(() => toast.success(t("skillInfo.pathCopied")))
      .catch(() => toast.error(t("skillInfo.pathCopyFailed")));
  }, [skill.homePath, t]);

  return (
    <div ref={containerRef} className="relative inline-flex items-center shrink-0">
      <button
        type="button"
        onMouseEnter={onEnter}
        onMouseLeave={onLeave}
        className="h-7 w-7 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-colors cursor-default"
      >
        <CircleEllipsis className="h-3.5 w-3.5" />
      </button>
      {visible && (
        <div
          onMouseEnter={onEnter}
          onMouseLeave={onLeave}
          className="popover-enter absolute right-0 top-8 z-50 w-64 rounded-lg border border-border bg-popover shadow-lg px-3 py-2.5 text-xs space-y-1.5"
        >
          {skill.repoOwner && skill.repoName && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] text-muted-foreground uppercase tracking-wide shrink-0">
                {t("skillInfo.repository")}
              </span>
              <button
                type="button"
                onClick={() => openUrl(`https://github.com/${skill.repoOwner}/${skill.repoName}`)}
                className="text-foreground text-right truncate hover:text-primary transition-colors cursor-pointer border-b border-transparent hover:border-primary"
              >
                {skill.repoOwner}/{skill.repoName}
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <span className="text-[10px] text-muted-foreground uppercase tracking-wide shrink-0">
              {t("skillInfo.origin")}
            </span>
            <span className="text-foreground text-right">
              {skill.origin === "ssot"
                ? "SSOT"
                : skill.origin === "external"
                  ? t("skillInfo.imported")
                  : t("skillInfo.local")}
            </span>
          </div>

          {skill.homePath && (
            <button
              type="button"
              title={skill.homePath}
              onClick={copyHomePath}
              className="flex w-full items-center justify-between gap-x-4 text-foreground cursor-pointer"
            >
              <span className="text-[10px] text-muted-foreground uppercase tracking-wide shrink-0">
                {t("skillInfo.location")}
              </span>
              <span className="group relative min-w-0 flex-1">
                <span className="flex flex-row-reverse overflow-hidden transition-colors group-hover:text-primary [-webkit-mask-image:linear-gradient(to_right,transparent,black_24px)] [mask-image:linear-gradient(to_right,transparent,black_24px)]">
                  <span className="whitespace-nowrap font-mono">{skill.homePath}</span>
                </span>
                <Copy className="absolute right-0 top-1/2 -translate-y-1/2 box-content h-3 w-3 rounded-sm bg-popover p-0.5 text-muted-foreground/60 opacity-0 transition-opacity group-hover:opacity-100" />
              </span>
            </button>
          )}

          <div className="flex items-center justify-between gap-3">
            <span className="text-[10px] text-muted-foreground uppercase tracking-wide shrink-0">
              {t("skillInfo.installed")}
            </span>
            <span className="text-foreground text-right">
              {formatRelativeDate(skill.installedAt)}
            </span>
          </div>

          {skill.updatedAt > 0 && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] text-muted-foreground uppercase tracking-wide shrink-0">
                {t("skillInfo.updated")}
              </span>
              <span className="text-foreground text-right">
                {formatRelativeDate(skill.updatedAt)}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface SkillHeroProps {
  skill: InstalledSkill;
  onUpdate?: () => void;
  onConfigure?: () => void;
  onRemove?: () => void;
  onArchive?: () => void;
  onRestore?: () => void;
  onToggleStar?: () => void;
  onOpenDir?: () => void;
  onBack?: () => void;
  starred?: boolean;
  updatePending?: boolean;
  removePending?: boolean;
  archivePending?: boolean;
  restorePending?: boolean;
  archiveDisabled?: boolean;
  archiveDisabledReason?: string;
  updateSuccess?: boolean;
  updateUpToDate?: boolean;
}

export function SkillHero({
  skill,
  onUpdate,
  onConfigure,
  onRemove,
  onArchive,
  onRestore,
  onToggleStar,
  onOpenDir,
  onBack,
  starred,
  updatePending,
  removePending,
  archivePending,
  restorePending,
  archiveDisabled,
  archiveDisabledReason,
  updateSuccess,
  updateUpToDate,
}: SkillHeroProps) {
  const { t } = useTranslation();
  const { data: agentConfigs } = useAgentConfigs();
  const visibleAgentOrder = useVisibleAgentOrder();
  const { namespace, name } = parseSkillName(skill.name);
  const linkedAgents = getVisibleLinkedAgents(skill.apps, visibleAgentOrder);
  const AgentBadge = onConfigure ? "button" : "span";
  const visibleAgents = onConfigure ? linkedAgents.slice(0, 3) : linkedAgents;
  const canUpdate = skill.origin === "ssot" && !!(skill.repoOwner && skill.repoName);
  const canAudit = !!(skill.repoOwner && skill.repoName && skill.directory);
  const overflowAgents = linkedAgents.slice(visibleAgents.length);

  return (
    <div className="px-5 pt-4 pb-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && <BackButton onClick={onBack} title={t("common.back")} />}
          {namespace && (
            <Badge
              variant="secondary"
              className="text-[10px] px-2 py-0 h-6 font-semibold tracking-wide uppercase shrink-0"
            >
              {namespace}
            </Badge>
          )}
          <h1 className="text-xl font-bold tracking-tight leading-tight truncate">{name}</h1>
          {linkedAgents.length > 0 && agentConfigs && (
            <div className="min-w-0 inline-flex flex-wrap items-center gap-1.5 relative top-[1.5px]">
              {visibleAgents.map((agent) => {
                const color = getAgentColor(agent, agentConfigs);
                return (
                  <AgentBadge
                    key={agent}
                    type={onConfigure ? "button" : undefined}
                    onClick={onConfigure}
                    className={cn(
                      "px-2.5 py-1 h-6 text-[11px] rounded-lg font-medium",
                      onConfigure &&
                        "cursor-pointer hover:ring-1 hover:ring-border transition-shadow",
                      color.bg,
                      color.text,
                      color.darkBg,
                      color.darkText,
                    )}
                  >
                    {getAgentLabel(agent, agentConfigs)}
                  </AgentBadge>
                );
              })}
              {overflowAgents.length > 0 && (
                <button
                  type="button"
                  onClick={onConfigure}
                  title={overflowAgents
                    .map((agent) => getAgentLabel(agent, agentConfigs))
                    .join(", ")}
                  aria-label={`+${overflowAgents.length} · ${t("skillHero.configureAgents")}`}
                  className="px-2.5 py-1 h-6 text-[11px] rounded-lg text-muted-foreground font-medium bg-muted cursor-pointer hover:text-foreground hover:ring-1 hover:ring-border transition-colors"
                >
                  +{overflowAgents.length}
                </button>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onToggleStar && <StarButton starred={starred ?? false} onToggle={onToggleStar} />}
          <SkillInfoPopover skill={skill} />
          {onUpdate && canUpdate && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={onUpdate}
              disabled={updatePending || updateSuccess || updateUpToDate}
              title={
                updateSuccess
                  ? t("skillHero.updated")
                  : updateUpToDate
                    ? t("skillHero.upToDate")
                    : updatePending
                      ? t("skillHero.updating")
                      : t("skillHero.updateFromGit")
              }
            >
              {updateSuccess ? (
                <CircleArrowUp className="h-3.5 w-3.5 text-green-600" />
              ) : updateUpToDate ? (
                <Check className="h-3.5 w-3.5 text-muted-foreground" />
              ) : updatePending ? (
                <CircleArrowUp className="h-3.5 w-3.5 animate-pulse" />
              ) : (
                <CircleArrowUp className="h-3.5 w-3.5" />
              )}
            </Button>
          )}
          {canAudit && (
            <SkillAuditCard
              owner={skill.repoOwner!}
              repo={skill.repoName!}
              slug={skill.directory}
              display="icon"
            />
          )}
          {onConfigure && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={onConfigure}
              title={t("skillHero.configureAgents")}
            >
              <Settings className="h-3.5 w-3.5" />
            </Button>
          )}
          {onOpenDir && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={onOpenDir}
              title={t("skillHero.openInFileManager")}
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </Button>
          )}
          {onRestore && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={onRestore}
              disabled={restorePending}
              title={restorePending ? t("common.restoring") : t("common.restore")}
            >
              <ArchiveRestore className="h-3.5 w-3.5" />
            </Button>
          )}
          {onArchive && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={onArchive}
              disabled={archivePending || archiveDisabled}
              title={
                archiveDisabled
                  ? (archiveDisabledReason ?? t("archiveDialog.dirtyHint"))
                  : archivePending
                    ? t("common.archiving")
                    : t("common.archive")
              }
            >
              <Archive className="h-3.5 w-3.5" />
            </Button>
          )}
          {onRemove && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-destructive hover:text-destructive"
              onClick={onRemove}
              disabled={removePending}
              title={t("skillHero.removeSkill")}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
