import "server-only";
import { NextCommerce } from "@repo/commerce-checkout/bindings";
import { moneyToUnits } from "@repo/commerce-core/domain/money";
import type { OrderId, OrderSnapshot } from "@repo/commerce-core/domain/order";
import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import { Effect, Option } from "effect";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { findOrderConfirmation } from "../order-confirmation";
import { paymentMethodLabel } from "./payment-method-label";

const formatMoney = (order: OrderSnapshot, locale: Locale) =>
  new Intl.NumberFormat(locale, {
    currency: order.totalPrice.currencyCode,
    style: "currency",
  }).format(moneyToUnits(order.totalPrice));

export async function CheckoutOrderConfirmationPage({
  anonymousAccess,
  locale,
  orderId,
}: {
  readonly anonymousAccess?: {
    readonly cartId: OrderSnapshot["cartId"];
    readonly orderId: OrderId;
  };
  readonly locale: Locale;
  readonly orderId: OrderId;
}) {
  await connection();

  const input =
    anonymousAccess === undefined ? { orderId } : { anonymousAccess, orderId };

  const confirmation = await NextCommerce.runPromise(
    findOrderConfirmation(input).pipe(
      NextCommerce.provide(locale),
      Effect.catchTag("CommerceRequestContextNotFound", () =>
        Effect.succeed(Option.none())
      )
    )
  );

  if (Option.isNone(confirmation)) {
    notFound();
  }

  const t = await getTranslations({ locale, namespace: "web.checkout" });
  const { order, paymentStatus } = confirmation.value;
  return (
    <main className="container mx-auto max-w-3xl p-6">
      <section
        className="grid gap-3 rounded-md border border-border p-6"
        data-order-confirmation={order.id}
      >
        <h1 className="font-semibold text-2xl">{t("order.confirmed")}</h1>
        <p>{t("order.number", { number: order.number })}</p>
        <p data-order-payment-method>
          {paymentMethodLabel(order.paymentMethod, t)}
        </p>
        <p
          data-commerce-money="order-total"
          data-currency={order.totalPrice.currencyCode}
          data-minor-amount={order.totalPrice.centAmount}
        >
          {formatMoney(order, locale)}
        </p>
        {paymentStatus === "pending" ? (
          <output>{t("order.pending")}</output>
        ) : null}
      </section>
    </main>
  );
}
