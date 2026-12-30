"use client";

import { useLocale, useTranslations } from "@repo/i18n";
import { locales } from "@repo/i18n/config";
import { usePathname, useRouter } from "@repo/i18n/navigation";

import { RegionSelector } from "./region-selector";

/** Language navigation for sites without Commerce. */
export const LocaleSelector = () => {
  const locale = useLocale();
  const t = useTranslations("web.site");
  const pathname = usePathname();
  const router = useRouter();
  const names = new Intl.DisplayNames([locale], { type: "language" });

  return (
    <RegionSelector
      label={t("language")}
      options={locales.map((value) => ({
        id: value,
        label: names.of(value) ?? value,
        shortLabel: value,
      }))}
      selectedId={locale}
      onSelect={(id) => {
        const selected = locales.find((value) => value === id);
        if (selected) {
          // next-intl also updates the preference cookie when the default
          // language has no visible URL prefix.
          router.push(pathname, { locale: selected });
        }
      }}
    />
  );
};
