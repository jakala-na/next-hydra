import "server-only";
import { NextCommerce } from "@repo/commerce-b2b/bindings";
import { CommerceCartProvider } from "@repo/commerce-core/cart";
import { BusinessUnitSwitcher } from "@repo/design-system/components/layout/business-unit-switcher";
import { getLocale } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import { Suspense } from "react";
import type { ComponentProps } from "react";

import { selectCompany } from "./actions";
import { companyNavigationProgram } from "./programs";

const companyNavigation = async (locale: Locale) =>
  await NextCommerce.runPromise(companyNavigationProgram(locale));

export async function CompanySwitcher() {
  const locale = await getLocale();
  const data = await companyNavigation(locale);
  if (!data) {
    return null;
  }
  return (
    <BusinessUnitSwitcher
      currentBusinessUnitId={data.selected}
      items={data.memberships.map((membership) => ({
        id: membership.businessUnitId,
        label: membership.businessUnitLabel,
      }))}
      label="Purchasing company"
      onSwitchBusinessUnit={selectCompany}
    />
  );
}

/** Keep company carts out of sign-in pages and reset client cart state when the buying company changes. */
async function ReadyCompanyCommerceProvider(
  props: ComponentProps<typeof CommerceCartProvider>
) {
  const data = await companyNavigation(props.locale);
  return (
    <CommerceCartProvider
      {...props}
      key={data?.selected ?? "no-company"}
      cartPromise={data?.selected ? undefined : Promise.resolve(null)}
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
