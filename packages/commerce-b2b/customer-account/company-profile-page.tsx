import "server-only";
import { NextCommerce } from "@repo/commerce-b2b/bindings";
import { CustomerArea } from "@repo/design-system/components/layout/customer-area";
import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import { Effect } from "effect";

import { hasCompanyPermission } from "../permissions";
import { saveCompanyProfileAction } from "./company-profile-actions";
import { CompanyProfileForm } from "./company-profile-form";
import { getCompanyProfile } from "./company-profile-programs";

export async function CompanyProfilePage({
  locale,
}: {
  readonly locale: Locale;
}) {
  const { profile, canEdit } = await NextCommerce.runPromise(
    Effect.gen(function* () {
      return {
        canEdit: yield* hasCompanyPermission("company.profile.update"),
        profile: yield* getCompanyProfile(),
      };
    }).pipe(NextCommerce.provide(locale))
  );
  const t = await getTranslations({ locale, namespace: "web.customerArea" });
  return (
    <CustomerArea
      accountLabel={profile.companyName}
      title={t("companyProfile.title")}
      description={t("companyProfile.description")}
      navigation={[
        { href: `/${locale}/account/orders`, label: t("navigation.orders") },
        {
          href: `/${locale}/account`,
          label: t("navigation.accountManagement"),
        },
        {
          current: true,
          href: `/${locale}/account/company`,
          label: t("companyProfile.title"),
        },
      ]}
    >
      <CompanyProfileForm
        key={`${profile.businessUnitId}:${profile.revision}`}
        profile={{
          billingAddress: profile.billingAddress,
          businessUnitId: profile.businessUnitId,
          companyName: profile.companyName,
          name: profile.name,
          phone: profile.phone,
          revision: profile.revision,
          shippingAddress: profile.shippingAddress,
        }}
        canEdit={canEdit}
        save={saveCompanyProfileAction}
      />
    </CustomerArea>
  );
}
