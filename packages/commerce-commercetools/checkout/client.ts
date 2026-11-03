import "server-only";
import type { Cart, Order } from "@commercetools/platform-sdk";
import { ClientBuilder } from "@commercetools/ts-client";
import {
  Clock,
  Config,
  Context,
  Data,
  Effect,
  Layer,
  Redacted,
  Schema,
} from "effect";

import { commercetoolsRestClientLayer } from "../client/layers";
import { CommercetoolsRestClient } from "../client/rest-client";
import { commercetoolsProviderFailureReason } from "../client/versioned-write";
import { CommercetoolsConfig } from "../config/config";
import {
  CheckoutCartUnavailable,
  CheckoutOrderNotFound,
  CheckoutSessionOutcomeUnknown,
  CheckoutUnavailable,
} from "./schema";
import type { CheckoutSession } from "./schema";

const SessionResponse = Schema.Struct({
  activeCart: Schema.Struct({
    cartRef: Schema.Struct({ id: Schema.NonEmptyString }),
  }),
  expiryAt: Schema.NonEmptyString,
  id: Schema.NonEmptyString,
  metadata: Schema.Struct({ applicationKey: Schema.NonEmptyString }),
  state: Schema.Literal("ACTIVE"),
});
const Status = Schema.Struct({ statusCode: Schema.Int });
class CheckoutTransportFailure extends Data.TaggedError(
  "CheckoutTransportFailure"
)<{
  readonly cause: unknown;
  readonly statusCode: number | undefined;
}> {}
class CheckoutSessionInvalid extends Data.TaggedError(
  "CheckoutSessionInvalid"
) {}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- This is the SDK rejection boundary; decode status once and keep diagnostics private.
const transportFailure = (cause: unknown) => {
  const status = Schema.decodeUnknownOption(Status)(cause);
  return new CheckoutTransportFailure({
    cause,
    statusCode: status._tag === "Some" ? status.value.statusCode : undefined,
  });
};

export type CheckoutProviderCart = Pick<
  Cart,
  "id" | "customerId" | "store" | "businessUnit" | "cartState" | "shippingMode"
> & {
  readonly lineItems: readonly { readonly id: string }[];
};
export type CheckoutProviderOrder = Pick<
  Order,
  | "id"
  | "customerId"
  | "store"
  | "businessUnit"
  | "cart"
  | "orderNumber"
  | "paymentState"
  | "totalPrice"
  | "taxedPrice"
>;

export class CommercetoolsCheckoutClient extends Context.Service<
  CommercetoolsCheckoutClient,
  {
    readonly cart: (
      id: string
    ) => Effect.Effect<
      CheckoutProviderCart,
      | typeof CheckoutCartUnavailable.schema.Type
      | typeof CheckoutUnavailable.schema.Type
    >;
    readonly order: (
      id: string
    ) => Effect.Effect<
      CheckoutProviderOrder,
      | typeof CheckoutOrderNotFound.schema.Type
      | typeof CheckoutUnavailable.schema.Type
    >;
    readonly createSession: (
      cartId: string
    ) => Effect.Effect<
      CheckoutSession,
      | typeof CheckoutCartUnavailable.schema.Type
      | typeof CheckoutSessionOutcomeUnknown.schema.Type
    >;
  }
>()("@repo/commerce-commercetools/CheckoutClient") {}

const unavailable = () =>
  CheckoutUnavailable.make({ message: "Checkout is temporarily unavailable." });

export const checkoutClientLayer = Layer.effect(
  CommercetoolsCheckoutClient,
  Effect.gen(function* () {
    const config = yield* CommercetoolsConfig;
    const { apiRoot } = yield* CommercetoolsRestClient;
    const applicationKey = yield* Config.NonEmptyString(
      "COMMERCETOOLS_CHECKOUT_APPLICATION_KEY"
    );
    if (
      !config.scope
        .split(/\s+/u)
        .includes(`manage_sessions:${config.projectKey}`)
    ) {
      return yield* Effect.die(
        new Error(
          "Commercetools Checkout requires manage_sessions for the selected project."
        )
      );
    }
    const sessions = new ClientBuilder()
      .withProjectKey(config.projectKey)
      .withClientCredentialsFlow({
        credentials: {
          clientId: config.clientId,
          clientSecret: Redacted.value(config.clientSecret),
        },
        host: `https://auth.${config.region}.commercetools.com`,
        httpClient: fetch,
        projectKey: config.projectKey,
        scopes: config.scope.split(/\s+/u),
      })
      .withHttpMiddleware({
        enableRetry: false,
        host: `https://session.${config.region}.commercetools.com`,
        httpClient: fetch,
      })
      .build();

    const readFailure = (error: CheckoutTransportFailure) => {
      if (commercetoolsProviderFailureReason(error.cause) !== "unavailable") {
        return Effect.die(error);
      }
      return Effect.fail(unavailable());
    };

    return CommercetoolsCheckoutClient.of({
      cart: (id) =>
        Effect.tryPromise({
          catch: transportFailure,
          try: async () => {
            const response = await apiRoot
              .carts()
              .withId({ ID: id })
              .get()
              .execute();
            return response.body;
          },
        }).pipe(
          Effect.tapError((error) =>
            Effect.logError("Checkout cart read failed", {
              statusCode: error.statusCode,
            })
          ),
          Effect.catch(
            (
              error
            ): ReturnType<CommercetoolsCheckoutClient["Service"]["cart"]> => {
              const status = error.statusCode;
              return status === 404
                ? Effect.fail(
                    CheckoutCartUnavailable.make({
                      message: "Refresh the cart before starting checkout.",
                    })
                  )
                : readFailure(error);
            }
          )
        ),
      createSession: (cartId) =>
        Effect.tryPromise({
          catch: transportFailure,
          try: async () => {
            const response = await sessions.execute<
              typeof SessionResponse.Encoded
            >({
              body: {
                cart: { cartRef: { id: cartId } },
                metadata: { applicationKey },
              },
              method: "POST",
              uri: `/${encodeURIComponent(config.projectKey)}/sessions`,
            });
            return response.body;
          },
        }).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(SessionResponse)),
          Effect.flatMap((session) =>
            Effect.gen(function* () {
              const now = yield* Clock.currentTimeMillis;
              if (
                session.activeCart.cartRef.id !== cartId ||
                session.metadata.applicationKey !== applicationKey ||
                Date.parse(session.expiryAt) <= now ||
                !Number.isFinite(Date.parse(session.expiryAt))
              ) {
                return yield* Effect.fail(new CheckoutSessionInvalid());
              }
              return {
                expiryAt: session.expiryAt,
                projectKey: config.projectKey,
                region: config.region,
                sessionId: session.id,
              };
            })
          ),
          Effect.tapError((error) =>
            Effect.logError("Checkout session creation failed", {
              failure: error._tag,
              statusCode:
                error._tag === "CheckoutTransportFailure"
                  ? error.statusCode
                  : undefined,
            })
          ),
          Effect.catch(
            (
              error
            ): ReturnType<
              CommercetoolsCheckoutClient["Service"]["createSession"]
            > => {
              const status =
                error._tag === "CheckoutTransportFailure"
                  ? error.statusCode
                  : undefined;
              if (status !== undefined) {
                if (status === 400 || status === 404 || status === 409) {
                  return Effect.fail(
                    CheckoutCartUnavailable.make({
                      message: "Refresh the cart before starting checkout.",
                    })
                  );
                }
                if (status === 401 || status === 403) {
                  return Effect.die(error);
                }
              }
              return Effect.fail(
                CheckoutSessionOutcomeUnknown.make({
                  message: "Refresh checkout before starting a new session.",
                })
              );
            }
          )
        ),
      order: (id) =>
        Effect.tryPromise({
          catch: transportFailure,
          try: async () => {
            const response = await apiRoot
              .orders()
              .withId({ ID: id })
              .get()
              .execute();
            return response.body;
          },
        }).pipe(
          Effect.tapError((error) =>
            Effect.logError("Checkout order read failed", {
              statusCode: error.statusCode,
            })
          ),
          Effect.catch(
            (
              error
            ): ReturnType<CommercetoolsCheckoutClient["Service"]["order"]> => {
              const status = error.statusCode;
              return status === 404
                ? Effect.fail(
                    CheckoutOrderNotFound.make({
                      message: "The order could not be found.",
                    })
                  )
                : readFailure(error);
            }
          )
        ),
    });
  })
);

export const checkoutClientLive = checkoutClientLayer.pipe(
  Layer.provide(
    Layer.merge(CommercetoolsConfig.layer, commercetoolsRestClientLayer)
  )
);
