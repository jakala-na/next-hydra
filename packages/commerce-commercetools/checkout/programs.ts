import type { CommercePrincipal } from "@repo/commerce-core/domain/commerce-request-context";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import { Effect, Option, Schema } from "effect";

import { payableTotal } from "../cart/price";
import type { CheckoutProviderCart, CheckoutProviderOrder } from "./client";
import { CommercetoolsCheckoutClient } from "./client";
import type { CheckoutOrderAccess } from "./schema";
import {
  CheckoutCartUnavailable,
  CheckoutOrder,
  CheckoutOrderNotFound,
} from "./schema";

const belongsToBuyer = (
  resource: CheckoutProviderCart | CheckoutProviderOrder,
  principal: CommercePrincipal,
  storeKey: string,
  access?: CheckoutOrderAccess
) => {
  if (resource.store?.key !== storeKey || resource.businessUnit !== undefined) {
    return false;
  }
  switch (principal._tag) {
    case "B2CPurchasingPrincipal": {
      return resource.customerId === principal.customerId;
    }
    case "AnonymousCommercePrincipal": {
      return (
        resource.customerId === undefined &&
        ((principal.anonymousCartId !== undefined &&
          ("cartState" in resource ? resource.id : resource.cart?.id) ===
            principal.anonymousCartId) ||
          (!("cartState" in resource) &&
            access !== undefined &&
            access.orderId === resource.id &&
            access.storeKey === storeKey &&
            access.cartId === resource.cart?.id))
      );
    }
    case "CustomerCommercePrincipal": {
      return false;
    }
    default: {
      return principal satisfies never;
    }
  }
};

export const startCheckout = Effect.fn("CommercetoolsCheckout.start")(
  function* () {
    const context = yield* CommerceContext;
    const client = yield* CommercetoolsCheckoutClient;
    const state = yield* CurrentCart.get();
    if (
      Option.isNone(state) ||
      state.value.cart.lineItems.length === 0 ||
      state.value.violations.length > 0
    ) {
      return yield* Effect.fail(
        CheckoutCartUnavailable.make({
          message: "Adjust the cart before starting checkout.",
        })
      );
    }
    const cart = yield* client.cart(state.value.cart.id);
    if (
      cart.cartState !== "Active" ||
      cart.shippingMode !== "Single" ||
      cart.lineItems.length === 0 ||
      !belongsToBuyer(cart, context.principal, context.store.storeKey)
    ) {
      return yield* Effect.fail(
        CheckoutCartUnavailable.make({
          message: "This cart cannot be used for checkout.",
        })
      );
    }
    return yield* client.createSession(cart.id);
  }
);

export const readCheckoutOrder = Effect.fn("CommercetoolsCheckout.readOrder")(
  function* (id: string, access?: CheckoutOrderAccess) {
    const context = yield* CommerceContext;
    const client = yield* CommercetoolsCheckoutClient;
    const order = yield* client.order(id);
    if (
      !belongsToBuyer(order, context.principal, context.store.storeKey, access)
    ) {
      return yield* Effect.fail(
        CheckoutOrderNotFound.make({ message: "The order could not be found." })
      );
    }
    return order;
  }
);

export const toCheckoutOrder = (order: CheckoutProviderOrder) => {
  const receipt: CheckoutOrder = {
    id: order.id,
    paymentStatus: "pending",
    totalPrice: payableTotal(order),
  };
  if (order.orderNumber !== undefined) {
    Object.assign(receipt, { number: order.orderNumber });
  }
  if (order.paymentState === "Paid") {
    Object.assign(receipt, { paymentStatus: "confirmed" });
  }
  if (order.paymentState === "Failed") {
    Object.assign(receipt, { paymentStatus: "failed" });
  }
  return Schema.decodeEffect(CheckoutOrder)(receipt).pipe(Effect.orDie);
};

export const findCheckoutOrder = Effect.fn("CommercetoolsCheckout.findOrder")(
  function* (id: string, access?: CheckoutOrderAccess) {
    const order = yield* readCheckoutOrder(id, access);
    return yield* toCheckoutOrder(order);
  }
);

/** Browser recovery is scoped to the server-resolved buyer and market. */
export const checkoutBuyerKey = Effect.gen(function* () {
  const { principal, store } = yield* CommerceContext;
  switch (principal._tag) {
    case "B2CPurchasingPrincipal": {
      return JSON.stringify([
        store.storeKey,
        principal._tag,
        principal.authUserId,
      ]);
    }
    case "AnonymousCommercePrincipal": {
      return principal.anonymousCartId === undefined
        ? null
        : JSON.stringify([
            store.storeKey,
            principal._tag,
            principal.anonymousCartId,
          ]);
    }
    case "CustomerCommercePrincipal": {
      return null;
    }
    default: {
      return principal satisfies never;
    }
  }
});
