import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTheme, type Theme } from "@/hooks/useTheme";

const themeOptionDefs: {
  value: Theme;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { value: "light", labelKey: "settings.theme.light", icon: Sun },
  { value: "dark", labelKey: "settings.theme.dark", icon: Moon },
  { value: "system", labelKey: "settings.theme.system", icon: Monitor },
];

export function ThemeSettings() {
  const { theme, setTheme } = useTheme();
  const { t } = useTranslation();

  return (
    <section className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">{t("settings.theme.description")}</p>
      <div className="inline-flex gap-0.5 rounded-lg bg-muted p-[3px]">
        {themeOptionDefs.map((opt) => (
          <Button
            key={opt.value}
            type="button"
            size="sm"
            variant={theme === opt.value ? "default" : "ghost"}
            className={cn(
              "h-8 min-w-[80px] gap-1.5 text-[13px]",
              theme !== opt.value && "text-muted-foreground hover:text-foreground hover:bg-card/50",
            )}
            onClick={(e) => setTheme(opt.value, e)}
          >
            <opt.icon className="h-3.5 w-3.5" />
            {t(opt.labelKey)}
          </Button>
        ))}
      </div>
    </section>
  );
}
