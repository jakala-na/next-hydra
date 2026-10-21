import { useTranslations } from "@repo/i18n";
import type { ReactNode } from "react";

export interface ProductDetailProps {
  readonly title: string;
  readonly categoryName?: string;
  readonly children: ReactNode;
  readonly dialogs?: ReactNode;
}

export function ProductDetail({
  title,
  categoryName,
  children,
  dialogs,
}: ProductDetailProps) {
  const t = useTranslations("web.navigation");

  return (
    <div className="container py-12">
      <div className="mb-8 flex items-center gap-2 text-muted-foreground text-sm">
        <span>{t("home")}</span>
        <span>/</span>
        <span>{t("products")}</span>
        <span>/</span>
        <span>{categoryName ?? t("categoryFallback")}</span>
        <span>/</span>
        <span className="text-foreground">{title}</span>
      </div>
      {children}
      {dialogs}
    </div>
  );
}
