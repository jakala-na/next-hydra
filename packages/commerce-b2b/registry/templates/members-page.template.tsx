import { CustomerAccountPage } from "@repo/commerce-b2b/customer-account";
/*{% echo imports %}*/
import { CompanyMembersSkeleton } from "@repo/commerce-b2b/customer-account/loading";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";
import { Suspense } from "react";

export default async function Members({
  params,
}: {
  readonly params: Promise<{ readonly locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return (
    <Suspense fallback={<CompanyMembersSkeleton />}>
      <CustomerAccountPage locale={locale} />
    </Suspense>
  );
}
