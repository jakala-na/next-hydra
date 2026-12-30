import { useTranslations } from "@repo/i18n";

export function CombinedSearchSkeleton() {
  const t = useTranslations("web.search");
  return (
    <div aria-label={t("loading")} className="space-y-8">
      <div className="h-12 animate-pulse rounded-md bg-muted" />
      <div className="h-12 animate-pulse rounded-md bg-muted" />
      <div className="space-y-5">
        <div className="h-56 animate-pulse rounded-lg bg-muted" />
        <div className="h-56 animate-pulse rounded-lg bg-muted" />
      </div>
    </div>
  );
}
