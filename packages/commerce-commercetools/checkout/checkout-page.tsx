import { NextCommerce } from "@repo/commerce-commercetools/checkout/bindings";
import type { Locale } from "@repo/i18n/types";
import { Effect, Option, Schema } from "effect";
import { connection } from "next/server";

import { CheckoutForm } from "./checkout-form";
import { checkoutBuyerKey } from "./programs";

export async function CheckoutPage({
  locale,
  searchParams,
}: {
  readonly locale: Locale;
  readonly searchParams: Promise<{
    readonly paymentReference?: string | string[];
  }>;
}) {
  await connection();
  const query = await searchParams;
  const paymentReference = Option.getOrUndefined(
    Schema.decodeUnknownOption(
      Schema.NonEmptyString.check(Schema.isPattern(/\S/u))
    )(query.paymentReference)
  );
  const buyerKey = await NextCommerce.runPromise(
    checkoutBuyerKey.pipe(
      NextCommerce.provide(locale),
      Effect.catchTags({
        CommerceAccountUnavailable: () => Effect.succeed(null),
        CommerceRequestContextNotFound: () => Effect.succeed(null),
      })
    )
  );
  return (
    <CheckoutForm
      locale={locale}
      buyerKey={buyerKey}
      returning={query.paymentReference !== undefined}
      paymentReference={paymentReference}
    />
  );
}
