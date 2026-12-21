/*{% echo imports %}*/
import { CheckoutPage } from "@repo/commerce-provider/customer-account/checkout-page";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";

export default async function Checkout({
  params,
}: {
  readonly params: Promise<{ readonly locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return <CheckoutPage locale={locale} />;
}
