/*{% echo imports %}*/
import { CompanyAccessSkeleton } from "@repo/commerce-b2b/customer-account/loading";
import { CompanyPage } from "@repo/commerce-provider/company/company-page";
import type { Locale } from "@repo/i18n/types";
import { Suspense } from "react";

export default async function Page({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  return (
    <Suspense fallback={<CompanyAccessSkeleton />}>
      <CompanyPage
        locale={locale}
        {...{
          /*{% if enabled.registration %}*/
          /*{% echo slots.registration | prepend: 'registrationLink: ' | append: ',' %}*/
          /*{% endif %}*/
        }}
      />
    </Suspense>
  );
}
