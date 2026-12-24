import "server-only";
/* oxlint-disable promise/prefer-await-to-callbacks, promise/prefer-await-to-then -- Effect combinators use callback APIs to transform Effect values. */
import type { CommerceRequestProvisionError } from "@repo/commerce-checkout/runtime";
import { CommerceAccountUnavailable } from "@repo/commerce-core/services/commerce-accounts";
import { toError } from "@repo/errors/boundary";
import type { Locale } from "@repo/i18n/types";
import { Effect, Layer, Schema } from "effect";

import { Actions } from "./actions";
import { AppRuntime, CommerceApp } from "./app-runtime";
import { nextCommerceRequest } from "./commerce-request";
import type { NextCommerceRequestOptions } from "./commerce-request";

export { CommerceApp } from "./app-runtime";
export { Actions } from "./actions";
export {
  makeCommerceRequest,
  makeNextCommerceRequest,
  type NextCommerceRequestOptions,
} from "./commerce-request";

type CommerceRuntimeServices = Effect.Services<
  Parameters<typeof AppRuntime.runPromise>[0]
>;

export type NextCommerceRequestError = CommerceRequestProvisionError;

const toCommerceBoundaryError = (cause: unknown) =>
  toError(cause, "The Commerce request failed.");

const logCommerceRequestCause = (error: CommerceAccountUnavailable) =>
  Effect.logError(error.message, error.cause ?? error).pipe(
    Effect.annotateLogs({
      "commerce.error.tag": error._tag,
    })
  );

const provide =
  (locale: Locale, options?: NextCommerceRequestOptions) =>
  <A, E, R>(program: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const request = yield* nextCommerceRequest(locale, options);
      return yield* program.pipe(
        Effect.provide(CommerceApp.requestLayer(request))
      );
    }).pipe(
      Effect.tapError((error) =>
        Schema.is(CommerceAccountUnavailable)(error)
          ? logCommerceRequestCause(error)
          : Effect.void
      )
    );

export const CommerceActions = Actions.provide(({ locale }) =>
  Layer.unwrap(
    nextCommerceRequest(locale).pipe(
      Effect.tapError((error) =>
        Schema.is(CommerceAccountUnavailable)(error)
          ? logCommerceRequestCause(error)
          : Effect.void
      ),
      Effect.map((request) =>
        CommerceApp.requestLayer(request).pipe(
          Layer.tapError((error) =>
            Schema.is(CommerceAccountUnavailable)(error)
              ? logCommerceRequestCause(error)
              : Effect.void
          )
        )
      )
    )
  )
);

export const NextCommerce = {
  provide,
  provideAddressBook: CommerceApp.provideAddressBook,
  provideContext:
    (locale: Locale, options?: NextCommerceRequestOptions) =>
    <A, E, R>(program: Effect.Effect<A, E, R>) =>
      Effect.gen(function* () {
        const request = yield* nextCommerceRequest(locale, options);
        return yield* program.pipe(
          Effect.provide(CommerceApp.contextLayer(request.context))
        );
      }),
  runPromise: async <A, E>(
    program: Effect.Effect<A, E, CommerceRuntimeServices>
  ) =>
    await AppRuntime.runPromise(
      program.pipe(
        Effect.mapError(toCommerceBoundaryError),
        Effect.catchDefect((defect) =>
          Effect.die(toCommerceBoundaryError(defect))
        )
      )
    ),
};
