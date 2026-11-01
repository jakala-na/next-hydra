/*{% echo imports %}*/
import { OrderDetailPage } from "@repo/commerce-b2c/orders/blended-pages";
import type { OrderSearchParams } from "@repo/commerce-core/orders/pages";
import { hasLocale, setRequestLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";
import { Suspense } from "react";

async function OrderPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly locale: string; readonly id?: string }>;
  readonly searchParams: Promise<OrderSearchParams>;
}) {
  const { locale, id } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  // oxlint-disable-next-line typescript/no-deprecated -- Uses the current locale route contract.
  setRequestLocale(locale);
  if (!id) notFound();
  return (
    <OrderDetailPage
      locale={locale}
      orderId={id}
      searchParams={await searchParams}
    />
  );
}

export default function Orders(props: Parameters<typeof OrderPage>[0]) {
  return (
    <Suspense fallback={null}>
      <OrderPage {...props} />
    </Suspense>
  );
}
