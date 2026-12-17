import { useTranslation } from "react-i18next";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { StarButton } from "@/components/skills/StarButton";
import { SkillBadges } from "@/components/skills/SkillBadges";
import { formatRelativeDate } from "@/lib/date";
import { Archive } from "lucide-react";
import type { InstalledSkill } from "@/types/skills";
import type { SkillIssues, ConsistencyTab } from "@/hooks/useSkillIssues";

interface SkillCardProps {
  skill: InstalledSkill;
  viewMode: "grid" | "list";
  onOpen: () => void;
  onToggleStar?: () => void;
  selected: boolean;
  onToggleSelect: () => void;
  issues?: SkillIssues;
  onNavigateConsistency?: (tab: ConsistencyTab, targetId: string) => void;
}

export function SkillCard({
  skill,
  viewMode,
  onOpen,
  onToggleStar,
  selected,
  onToggleSelect,
  issues,
  onNavigateConsistency,
}: SkillCardProps) {
  const { t } = useTranslation();
  const title = (
    <>
      <button
        type="button"
        onClick={onOpen}
        className={`text-left text-[14px] font-semibold leading-tight cursor-pointer hover:underline truncate ${viewMode === "grid" ? "text-foreground/92" : ""}`}
      >
        {skill.name}
      </button>
      {skill.isMine && (
        <Badge
          variant="secondary"
          className="text-[9px] px-1.5 py-0 h-4 bg-primary text-primary-foreground shrink-0"
        >
          {t("skill.mine")}
        </Badge>
      )}
      <SkillBadges issues={issues} onNavigate={onNavigateConsistency} />
    </>
  );
  const star = onToggleStar && (
    <StarButton starred={skill.starred ?? false} onToggle={onToggleStar} />
  );
  if (viewMode === "list") {
    const repoLabel =
      skill.origin === "plugin"
        ? (skill.pluginSource ?? "")
        : skill.repoOwner && skill.repoName
          ? `${skill.repoOwner}/${skill.repoName}`
          : "";
    return (
      <div className="flex items-center gap-4 px-5 py-2 hover:bg-accent/40 transition-colors group last:border-b-0">
        <div className="w-8 shrink-0 flex justify-center">
          <Checkbox
            checked={selected}
            onCheckedChange={onToggleSelect}
            aria-label={t("browse.selectRow", { name: skill.name })}
          />
        </div>
        <div className="w-48 shrink-0 min-w-0 flex items-center gap-2">{title}</div>
        <span className="flex-1 min-w-0 text-[13px] text-muted-foreground/80 truncate hidden @2xl/main:inline">
          {repoLabel}
        </span>

        <span className="w-28 shrink-0 text-[13px] text-muted-foreground/80 tabular-nums hidden @md/main:inline">
          {formatRelativeDate(skill.updatedAt)}
        </span>
        {star && (
          <div className="w-8 shrink-0 flex justify-center hidden @lg/main:flex">{star}</div>
        )}
      </div>
    );
  }

  return (
    <Card className="group h-full rounded-xl shadow-xs hover:shadow-[0_4px_8px_-2px_rgb(0_0_0/0.12)] dark:shadow-[0_1px_2px_rgb(0_0_0/0.20)] dark:hover:shadow-[0_4px_8px_-2px_rgb(0_0_0/0.30)] hover:-translate-y-0.5 transition-all duration-200">
      <CardHeader className="px-4 pt-4 pb-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">{title}</div>
          <div className="flex items-center gap-1 shrink-0">
            {"archivedAt" in skill && <Archive className="h-4 w-4 text-foreground/35" />}
            {star}
          </div>
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-3 pt-0">
        {skill.description && (
          <p className="text-[13px] text-foreground/55 line-clamp-2 mb-2 leading-relaxed">
            {skill.description}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
