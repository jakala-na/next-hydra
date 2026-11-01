/*{% echo imports %}*/
import { withAuth, getAuthRoutes } from "@repo/auth/server";
import { OrderDetailPage } from "@repo/commerce-b2c/orders/pages";
import type { OrderSearchParams } from "@repo/commerce-core/orders/pages";
import { prepareCustomerAccount } from "@repo/commerce-provider/customer-account/account-page";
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
  const query = await searchParams;
  const filter =
    typeof query.store === "string" && query.store
      ? `?${new URLSearchParams({ store: query.store })}`
      : "";
  const path = `/${locale}/account/orders/${encodeURIComponent(id)}`;
  await prepareCustomerAccount({
    locale,
    auth: { readSession: withAuth, routes: getAuthRoutes },
    returnTo: `${path}${filter}`,
  });
  return <OrderDetailPage locale={locale} orderId={id} searchParams={query} />;
}

export default function Orders(props: Parameters<typeof OrderPage>[0]) {
  return (
    <Suspense fallback={null}>
      <OrderPage {...props} />
    </Suspense>
  );
}
