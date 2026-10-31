/*{% echo imports %}*/
import { CustomerAccountPage } from "@repo/commerce-b2b/customer-account";
import { hasLocale, setRequestLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";

export default async function Account({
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
  return <CustomerAccountPage locale={locale} />;
}
