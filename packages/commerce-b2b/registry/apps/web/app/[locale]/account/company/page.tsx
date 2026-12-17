import { CompanyProfilePage } from "@repo/commerce-b2b/customer-account/company-profile-page";
import { CompanyProfileSkeleton } from "@repo/commerce-b2b/customer-account/loading";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";
import { Suspense } from "react";

export default async function Page({
  params,
}: {
  readonly params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return (
    <Suspense fallback={<CompanyProfileSkeleton />}>
      <CompanyProfilePage locale={locale} />
    </Suspense>
  );
}
