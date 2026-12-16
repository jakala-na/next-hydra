/*{% echo imports %}*/
import { CheckoutPage } from "@repo/commerce-provider/checkout/checkout-page";
import { hasLocale, setRequestLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";

export default async function Checkout({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly locale: string }>;
  readonly searchParams: Promise<{
    readonly paymentReference?: string | string[];
  }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);
  return <CheckoutPage locale={locale} searchParams={searchParams} />;
}
