/*{% echo imports %}*/
import { OrderConfirmationPage } from "@repo/commerce-provider/checkout/order-confirmation-page";
import { hasLocale } from "@repo/i18n";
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
  return <OrderConfirmationPage locale={locale} orderId={orderId} />;
}
