import { CompanyInvitationsPage } from "@repo/commerce-b2b/customer-account/company-invitations-page";
/*{% echo imports %}*/
import { CompanyMembersSkeleton } from "@repo/commerce-b2b/customer-account/loading";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";
import { Suspense } from "react";
export default async function Members({
  params,
}: {
  readonly params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return (
    <Suspense fallback={<CompanyMembersSkeleton />}>
      <CompanyInvitationsPage locale={locale} />
    </Suspense>
  );
}
