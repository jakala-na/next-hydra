import "server-only";
import type { NextRequestApi } from "@repo/actions/next-request";
import type {
  CommerceActionClient,
  NextCommerceRequestError,
} from "@repo/commerce-core/runtime/bindings";
import type { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import type { CurrentCart } from "@repo/commerce-core/services/current-cart";
import { Effect, Schema } from "effect";

import type { CommercetoolsCheckoutClient } from "./client";
import { startCheckout } from "./programs";
import { completeCheckout } from "./requests";
import {
  CheckoutActionError,
  CheckoutSession,
  CheckoutCompletionInput,
  CheckoutOrder,
} from "./schema";

const startProgram = () =>
  startCheckout().pipe(
    Effect.catchTag("CartPolicyFailure", Effect.die),
    Effect.catchTag("CartProviderFailure", (error) =>
      error.reason === "unavailable" ? Effect.fail(error) : Effect.die(error)
    ),
    Effect.tapError((error) =>
      Effect.logError("Checkout could not start", error)
    )
  );

type CheckoutFailure =
  | Effect.Error<ReturnType<typeof startProgram>>
  | Effect.Error<ReturnType<typeof completeCheckout>>
  | NextCommerceRequestError;
const publicFailure = (error: CheckoutFailure): CheckoutActionError => {
  switch (error._tag) {
    case "CommerceRequestContextNotFound": {
      return {
        _tag: error._tag,
        category: "not_found",
        code: "cart.contextUnavailable",
        message: "The cart is unavailable for the current account.",
        reason: error.reason,
        recovery: "refresh",
      };
    }
    case "CommerceAccountUnavailable": {
      return {
        _tag: error._tag,
        category: "unavailable",
        code: "commerceAccount.unavailable",
        message: "The customer account is temporarily unavailable.",
        recovery: "retry",
      };
    }
    case "CartProviderFailure": {
      return {
        _tag: error._tag,
        category: "unavailable",
        code: "cart.unavailable",
        message: "The cart is temporarily unavailable.",
        operation: error.operation,
        reason: "unavailable",
        recovery: "retry",
      };
    }
    case "CommercetoolsCheckoutCartUnavailable":
    case "CommercetoolsCheckoutSessionOutcomeUnknown":
    case "CommercetoolsCheckoutUnavailable":
    case "CurrentCartSelectionConflict":
    case "CommercetoolsCheckoutOrderNotFound": {
      return error;
    }
    default: {
      return error satisfies never;
    }
  }
};

export const makeCheckoutProcedures = <RuntimeServices, Context extends object>(
  actions: CommerceActionClient<
    CommerceContext | CurrentCart,
    RuntimeServices | CommercetoolsCheckoutClient | NextRequestApi,
    Context
  >
) => ({
  complete: actions
    .procedure("CommercetoolsCheckout.complete")
    .input(CheckoutCompletionInput)
    .output(CheckoutOrder)
    .error(CheckoutActionError)
    .mapError(publicFailure)
    .handle((input) =>
      completeCheckout(input).pipe(
        Effect.tapError((error) =>
          Effect.logError("Checkout could not complete", error)
        )
      )
    ),
  start: actions
    .procedure("CommercetoolsCheckout.start")
    .input(Schema.fromFormData(Schema.Struct({})))
    .output(CheckoutSession)
    .error(CheckoutActionError)
    .mapError(publicFailure)
    .handle(startProgram),
});
