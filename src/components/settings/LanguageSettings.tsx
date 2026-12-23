import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";

const languageOptions = [
  { value: "en", labelKey: "settings.language.en" },
  { value: "zh", labelKey: "settings.language.zh" },
] as const;

export function LanguageSettings() {
  const { i18n, t } = useTranslation();
  const currentLang = i18n.language;

  const handleLanguageChange = (lng: string) => {
    i18n.changeLanguage(lng);
  };

  return (
    <section className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">{t("settings.language.description")}</p>
      <div className="inline-flex gap-0.5 rounded-lg bg-muted p-[3px]">
        {languageOptions.map((opt) => (
          <Button
            key={opt.value}
            type="button"
            size="sm"
            variant={currentLang === opt.value ? "default" : "ghost"}
            className={cn(
              "h-8 min-w-[80px] gap-1.5 text-[13px]",
              currentLang !== opt.value &&
                "text-muted-foreground hover:text-foreground hover:bg-card/50",
            )}
            onClick={() => handleLanguageChange(opt.value)}
          >
            {t(opt.labelKey)}
          </Button>
        ))}
      </div>
    </section>
  );
}
