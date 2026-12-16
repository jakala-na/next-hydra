/*{% echo imports %}*/
import { OrderConfirmationPage } from "@repo/commerce-provider/checkout/order-confirmation-page";
import { hasLocale, setRequestLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";

export default async function Order({
  params,
}: {
  readonly params: Promise<{
    readonly locale: string;
    readonly orderId: string;
  }>;
}) {
  const { locale, orderId } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);
  return <OrderConfirmationPage locale={locale} orderId={orderId} />;
}
