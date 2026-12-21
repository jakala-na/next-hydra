import "server-only";
import { NextRequestApi } from "@repo/actions/next-request";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import { Effect, Option, Schema } from "effect";

import {
  findCheckoutOrder,
  readCheckoutOrder,
  toCheckoutOrder,
} from "./programs";
import { CheckoutOrderAccess } from "./schema";

export const CHECKOUT_ORDER_ACCESS_COOKIE = "commercetools-order-access";
const ORDER_ACCESS_COOKIE_OPTIONS = {
  httpOnly: true,
  maxAge: 60 * 60 * 24 * 90,
  path: "/",
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
};
const OrderAccessJson = Schema.fromJsonString(CheckoutOrderAccess);

const readOrderAccess = Effect.gen(function* () {
  const request = yield* NextRequestApi;
  const cookies = yield* request.getCookies();
  const value = cookies.get(CHECKOUT_ORDER_ACCESS_COOKIE)?.value;
  if (value === undefined) {
    return undefined;
  }
  return Option.getOrUndefined(Schema.decodeOption(OrderAccessJson)(value));
});

export const findCheckoutReceipt = Effect.fn("CommercetoolsCheckout.receipt")(
  function* (id: string) {
    return yield* findCheckoutOrder(id, yield* readOrderAccess);
  }
);

/** SDK events are candidates only. Persist receipt authority before retiring the cart. */
export const completeCheckout = Effect.fn("CommercetoolsCheckout.complete")(
  function* ({ orderId }: { readonly orderId: string }) {
    const order = yield* readCheckoutOrder(orderId, yield* readOrderAccess);
    const receipt = yield* toCheckoutOrder(order);
    const { principal, store } = yield* CommerceContext;
    if (
      principal._tag === "AnonymousCommercePrincipal" &&
      order.cart !== undefined
    ) {
      const cartId = order.cart.id;
      const request = yield* NextRequestApi;
      const cookies = yield* request.getCookies();
      const encoded = yield* Schema.encodeEffect(OrderAccessJson)({
        cartId,
        orderId: order.id,
        storeKey: store.storeKey,
      }).pipe(Effect.orDie);
      yield* Effect.sync(() => {
        cookies.set(
          CHECKOUT_ORDER_ACCESS_COOKIE,
          encoded,
          ORDER_ACCESS_COOKIE_OPTIONS
        );
      });
      // A repeated callback for an older order must not clear a newer cart.
      if (principal.anonymousCartId === order.cart.id) {
        yield* CurrentCart.forgetCart();
      }
    }
    return receipt;
  }
);
