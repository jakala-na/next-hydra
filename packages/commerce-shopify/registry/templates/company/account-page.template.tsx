/*{% echo imports %}*/
import { CompanyInvitationsPage } from "@repo/commerce-b2b/customer-account/company-invitations-page";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";
import { Suspense } from "react";
export default async function AccountPage({
  params,
}: {
  readonly params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return (
    <Suspense fallback={null}>
      <CompanyInvitationsPage locale={locale} />
    </Suspense>
  );
}
