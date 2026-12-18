import { NextCommerce } from "@repo/commerce-commercetools/checkout/bindings";
import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import { Effect } from "effect";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { findCheckoutReceipt } from "./requests";

export async function OrderConfirmationPage({
  locale,
  orderId,
}: {
  readonly locale: Locale;
  readonly orderId: string;
}) {
  await connection();
  const order = await NextCommerce.runPromise(
    findCheckoutReceipt(orderId).pipe(
      NextCommerce.provide(locale),
      Effect.catchTags({
        CommerceRequestContextNotFound: () => Effect.succeed(null),
        CommercetoolsCheckoutOrderNotFound: () => Effect.succeed(null),
      })
    )
  );
  if (order === null) {
    notFound();
  }
  const t = await getTranslations({
    locale,
    namespace: "web.checkout",
  });
  const total = new Intl.NumberFormat(locale, {
    currency: order.totalPrice.currencyCode,
    style: "currency",
  }).format(
    order.totalPrice.centAmount / 10 ** order.totalPrice.fractionDigits
  );
  return (
    <section className="mx-auto grid max-w-4xl gap-4 px-4 py-8">
      <h1 className="text-2xl font-semibold">{t("orderReceived")}</h1>
      <p>{t("orderNumber", { number: order.number ?? order.id })}</p>
      <p>{total}</p>
      <output className="block">{t(order.paymentStatus)}</output>
    </section>
  );
}
