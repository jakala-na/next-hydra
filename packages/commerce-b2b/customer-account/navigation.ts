import type { CustomerAreaNavigationItem } from "@repo/design-system/components/layout/customer-area";
import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";

/** Installed screens own their authorization when opened; navigation never starts a purchasing session. */
export const companyAccountNavigation = async (
  locale: Locale
): Promise<readonly CustomerAreaNavigationItem[]> => {
  const t = await getTranslations({ locale, namespace: "web.customerArea" });
  return [
    { href: `/${locale}/account/company`, label: t("companyProfile.title") },
    { href: `/${locale}/account/members`, label: t("navigation.members") },
  ];
};
