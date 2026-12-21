import {
  makeActionResultSchema,
  makeDisplayActionResultSchema,
} from "@repo/actions";
import { CartContextUnavailable } from "@repo/commerce-core/cart/action-result";
import {
  CartOperation,
  CurrentCartSelectionConflict,
} from "@repo/commerce-core/domain/cart-errors";
import { Money } from "@repo/commerce-core/domain/money";
import { definePublicError } from "@repo/errors";
import { Schema } from "effect";

export const CheckoutSession = Schema.Struct({
  expiryAt: Schema.NonEmptyString,
  projectKey: Schema.NonEmptyString,
  region: Schema.NonEmptyString,
  sessionId: Schema.NonEmptyString,
});
export type CheckoutSession = typeof CheckoutSession.Type;

export const CheckoutCartUnavailable = definePublicError({
  category: "conflict",
  code: "commercetoolsCheckout.cartUnavailable",
  fields: {},
  recovery: "refresh",
  status: 409,
  tag: "CommercetoolsCheckoutCartUnavailable",
});

export const CheckoutSessionOutcomeUnknown = definePublicError({
  category: "unavailable",
  code: "commercetoolsCheckout.sessionOutcomeUnknown",
  fields: {},
  recovery: "refresh",
  status: 503,
  tag: "CommercetoolsCheckoutSessionOutcomeUnknown",
});

export const CheckoutUnavailable = definePublicError({
  category: "unavailable",
  code: "commercetoolsCheckout.unavailable",
  fields: {},
  recovery: "retry",
  status: 503,
  tag: "CommercetoolsCheckoutUnavailable",
});

export const CheckoutOrderNotFound = definePublicError({
  category: "not_found",
  code: "commercetoolsCheckout.orderNotFound",
  fields: {},
  recovery: "refresh",
  status: 404,
  tag: "CommercetoolsCheckoutOrderNotFound",
});

export const CheckoutActionError = Schema.Union([
  CheckoutCartUnavailable.schema,
  CheckoutSessionOutcomeUnknown.schema,
  CheckoutUnavailable.schema,
  CheckoutOrderNotFound.schema,
  CartContextUnavailable,
  CurrentCartSelectionConflict,
  definePublicError({
    category: "unavailable",
    code: "cart.unavailable",
    fields: { operation: CartOperation, reason: Schema.Literal("unavailable") },
    recovery: "retry",
    status: 503,
    tag: "CartProviderFailure",
  }).schema,
  definePublicError({
    category: "unavailable",
    code: "commerceAccount.unavailable",
    fields: {},
    recovery: "retry",
    status: 503,
    tag: "CommerceAccountUnavailable",
  }).schema,
]);
export type CheckoutActionError = typeof CheckoutActionError.Type;

export const CheckoutActionResult = makeDisplayActionResultSchema(
  CheckoutSession,
  CheckoutActionError
);
export type CheckoutActionResult = typeof CheckoutActionResult.Encoded;

/** A verified provider receipt, independent of the custom checkout payment model. */
export const CheckoutOrder = Schema.Struct({
  id: Schema.NonEmptyString,
  number: Schema.optional(Schema.NonEmptyString),
  paymentStatus: Schema.Literals(["confirmed", "pending", "failed"]),
  totalPrice: Schema.Struct({
    ...Money.fields,
    fractionDigits: Schema.Int.check(
      Schema.isBetween({ maximum: 20, minimum: 0 })
    ),
  }),
});
export type CheckoutOrder = typeof CheckoutOrder.Type;

export const CheckoutCompleted = Schema.Struct({
  code: Schema.Literal("checkout_completed"),
  payload: Schema.Struct({
    order: Schema.Struct({ id: Schema.NonEmptyString }),
  }),
});

export const CheckoutCompletionInput = Schema.Struct({
  orderId: Schema.NonEmptyString,
});
export const CheckoutCompletionResult = makeActionResultSchema(
  CheckoutOrder,
  CheckoutActionError
);

/** A guest receipt grant is checked against the authoritative Order on every read. */
export const CheckoutOrderAccess = Schema.Struct({
  cartId: Schema.NonEmptyString,
  orderId: Schema.NonEmptyString,
  storeKey: Schema.NonEmptyString,
});
export type CheckoutOrderAccess = typeof CheckoutOrderAccess.Type;
