import "server-only";
import { NextCommerce } from "@repo/commerce-b2b/bindings";
import { CommerceCartProvider } from "@repo/commerce-core/cart";
import { BusinessUnitSwitcher } from "@repo/design-system/components/layout/business-unit-switcher";
import { getLocale } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import { Suspense } from "react";
import type { ComponentProps } from "react";

import { selectCompany } from "./actions";
import { companySwitcherLabels } from "./business-unit-switcher";
import { companyNavigationProgram } from "./programs";

const companyNavigation = async (locale: Locale) =>
  await NextCommerce.runPromise(companyNavigationProgram(locale));

export async function CompanySwitcher() {
  const locale = await getLocale();
  const data = await companyNavigation(locale);
  if (data?._tag !== "Company") {
    return null;
  }
  const { t, items } = await companySwitcherLabels(locale, data.memberships);
  return (
    <BusinessUnitSwitcher
      currentBusinessUnitId={data.selected}
      items={items}
      label={t("company")}
      switcherLabel={t("switcher")}
      onSwitchBusinessUnit={selectCompany}
    />
  );
}

/** Reset client cart state when the buying context changes. */
async function ReadyCompanyCommerceProvider(
  props: ComponentProps<typeof CommerceCartProvider>
) {
  const data = await companyNavigation(props.locale);
  const isGuest = data?._tag === "Guest";
  const selectedCompany = data?._tag === "Company" ? data.selected : undefined;
  const canReadCart = isGuest || selectedCompany !== undefined;
  return (
    <CommerceCartProvider
      {...props}
      key={isGuest ? "guest" : (selectedCompany ?? "no-company")}
      cartPromise={canReadCart ? props.cartPromise : Promise.resolve(null)}
    />
  );
}

export function CompanyCommerceProvider(
  props: ComponentProps<typeof CommerceCartProvider>
) {
  return (
    <Suspense
      fallback={
        <CommerceCartProvider {...props} cartPromise={Promise.resolve(null)} />
      }
    >
      <ReadyCompanyCommerceProvider {...props} />
    </Suspense>
  );
}
