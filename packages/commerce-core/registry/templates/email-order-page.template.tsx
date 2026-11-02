/*{% echo imports %}*/
import { EmailOrderPage } from "@repo/commerce-core/orders/email-page";
import { loadEmailOrder } from "@repo/commerce-provider/orders/email-runtime";
import { hasLocale, setRequestLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

async function OrderPage({
  params,
}: {
  readonly params: Promise<{ readonly locale: string; readonly id: string }>;
}) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  // oxlint-disable-next-line typescript/no-deprecated -- Uses the current locale route contract.
  setRequestLocale(locale);
  return <EmailOrderPage locale={locale} orderId={id} load={loadEmailOrder} />;
}

export default function Order(props: Parameters<typeof OrderPage>[0]) {
  return (
    <Suspense fallback={null}>
      <OrderPage {...props} />
    </Suspense>
  );
}
