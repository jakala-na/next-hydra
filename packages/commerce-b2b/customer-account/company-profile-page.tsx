import { NextCommerce } from "@repo/commerce-b2b/bindings";
import "server-only";
import { CustomerAreaContent } from "@repo/design-system/components/layout/customer-area";
import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import { Effect } from "effect";
import { connection } from "next/server";

import { hasCompanyPermission } from "../permissions";
import { saveCompanyProfileAction } from "./company-profile-actions";
import { CompanyProfileForm } from "./company-profile-form";
import { getCompanyProfile } from "./company-profile-programs";

export async function CompanyProfilePage({
  locale,
}: {
  readonly locale: Locale;
}) {
  await connection();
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
    <CustomerAreaContent
      accountLabel={profile.companyName}
      title={t("companyProfile.title")}
      description={t("companyProfile.description")}
    >
      <CompanyProfileForm
        key={`${profile.businessUnitId}:${profile.revision}`}
        // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment, effecttsgo/schema-class-object-literal -- Client component props must be plain, serializable data.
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
    </CustomerAreaContent>
  );
}
