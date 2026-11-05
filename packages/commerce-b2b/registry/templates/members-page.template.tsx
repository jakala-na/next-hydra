import { CustomerAccountPage } from "@repo/commerce-b2b/customer-account";
/*{% echo imports %}*/
import { CompanyMembersSkeleton } from "@repo/commerce-b2b/customer-account/loading";
import { hasLocale, setRequestLocale } from "@repo/i18n";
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
  // oxlint-disable-next-line typescript/no-deprecated -- Match the workspace's current locale route contract.
  setRequestLocale(locale);
  return (
    <Suspense fallback={<CompanyMembersSkeleton />}>
      <CustomerAccountPage locale={locale} />
    </Suspense>
  );
}
