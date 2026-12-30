"use client";

import { RegionSelector } from "@repo/design-system/components/layout/region-selector";
import { hasLocale, useLocale, useTranslations } from "@repo/i18n";
import { locales } from "@repo/i18n/config";
import { getPathname, usePathname } from "@repo/i18n/navigation";

import { storeConfiguration } from "./index";
import type { StoreConfiguration } from "./index";

/** Locale navigation selects the configured default Store for the destination locale. */
export const StoreSelector = ({
  configuration = storeConfiguration,
}: {
  readonly configuration?: StoreConfiguration;
}) => {
  const locale = useLocale();
  const t = useTranslations("web");
  const languages = new Intl.DisplayNames(locale, { type: "language" });
  const regions = new Intl.DisplayNames(locale, { type: "region" });
  const pathname = usePathname();
  const stores = configuration.filter(({ isDefault }) => isDefault);

  return (
    <RegionSelector
      label={t("currentRegion")}
      options={stores.map((store) => ({
        description: store.currency,
        id: store.locale,
        label:
          store.displayName ??
          (store.country
            ? `${regions.of(store.country)} (${languages.of(new Intl.Locale(store.locale).language)})`
            : (languages.of(store.locale) ?? store.locale)),
        shortLabel: `${store.displayCode ?? store.country ?? store.locale} (${store.currency})`,
      }))}
      selectedId={locale}
      onSelect={(id) => {
        const selected = stores.find((store) => store.locale === id);
        if (selected && hasLocale(locales, selected.locale)) {
          // Switch selling contexts with a document navigation. An explicit locale
          // updates the preference even when the default URL has no prefix.
          window.location.assign(
            getPathname({
              href: pathname,
              locale: selected.locale,
              forcePrefix: true,
            })
          );
        }
      }}
    />
  );
};
