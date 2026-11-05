import { createHash } from "node:crypto";

import type { VerifiedAccessToken } from "@repo/auth-contract/access-token";
import { AccessTokenVerifier } from "@repo/auth-contract/access-token";
import { accessTokenPermissionAdapterLayer } from "@repo/auth-contract/permissions";
import type { PermissionAdapter } from "@repo/auth-contract/permissions";
import { AuthUsers } from "@repo/auth-contract/users";
import {
  CommerceCustomerId,
  CommerceCustomerProfile,
} from "@repo/commerce-core/domain/commerce-account";
import {
  AuthUserId,
  B2CPurchasingPrincipal,
  CustomerCommercePrincipal,
} from "@repo/commerce-core/domain/commerce-request-context";
import { cartHttpPrograms } from "@repo/commerce-core/http/cart-api";
import { CommerceRequestHeaders } from "@repo/commerce-core/http/commerce-request";
import {
  orderHttpPrograms,
  orderHttpQueriesLayer,
} from "@repo/commerce-core/http/order-api";
import type { OrderHttpPrograms } from "@repo/commerce-core/http/order-api";
import { productHttpPrograms } from "@repo/commerce-core/http/product-api";
import type { ProductDiscovery } from "@repo/commerce-core/product/product-discovery";
import { CartPolicies } from "@repo/commerce-core/services/cart-policies";
import { CommerceBuyerAccounts } from "@repo/commerce-core/services/commerce-buyer-accounts";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import type { OrderQueries } from "@repo/commerce-core/services/order-queries";
import { resolveStore } from "@repo/commerce-core/store";
import { makeInputInvalid, makeSchemaErrorIssues } from "@repo/errors";
import { unexpectedHttpErrorsLayer } from "@repo/errors/http";
import { VersionedKeyValueStore } from "@repo/versioned-store";
import type { Config } from "effect";
import { Effect, Layer, Redacted, Schema } from "effect";
import {
  HttpEffect,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { HttpApiBuilder, HttpApiMiddleware } from "effect/http-api";

import { ShopifyCartSession } from "../cart/session";
import { cartStorageLayerWith } from "../cart/storage";
import { checkoutDestination } from "../checkout/programs";
import { ShopifyStorefrontClient } from "../client/storefront";
import { companyBuyerAccountsLayer } from "../company/accounts";
import { companyProductDiscoveryLayer } from "../company/product";
import type { ShopifyCustomerAccounts } from "../customer-account/accounts";
import type { customerAccountKeys } from "../customer-account/keys";
import type { keys } from "../keys";
import { orderQueriesLayer } from "../orders/queries";
import { productDiscoveryLayer } from "../product";
import { versionedKeyValueStoreLayer } from "../versioned-store";
import {
  cartSessionInvalid,
  commerceForbidden,
  commerceUnauthorized,
  commerceUnavailable,
  checkoutUnavailable,
  ShopifyCommerceHttpApi,
  ShopifyHttpBuyer,
  ShopifyHttpCart,
  ShopifyHttpIdentity,
  ShopifyHttpSchemaErrors,
} from "./api";
import { CART_SESSION_HEADER, openCartHttpSession } from "./cart-session";
import { mobileCustomerSession } from "./customer-session";
import { ShopifyHttpSession } from "./session";

const unauthorized = () =>
  commerceUnauthorized.make({
    message: "Valid site and Shopify customer authentication are required.",
  });
const forbidden = () =>
  commerceForbidden.make({
    message: "This purchasing context is inaccessible.",
  });
const unavailable = () =>
  commerceUnavailable.make({ message: "Commerce is temporarily unavailable." });
const invalidInput = (cause: Schema.SchemaError) =>
  makeInputInvalid({
    issues: makeSchemaErrorIssues(cause, "The commerce request is invalid."),
    message: "The commerce request is invalid.",
  });

export interface ShopifyHttpDependencies {
  readonly permissionAdapterLayer?: (
    token: VerifiedAccessToken | undefined
  ) => Layer.Layer<PermissionAdapter>;

  readonly authenticationLayer: Layer.Layer<
    AccessTokenVerifier,
    Config.ConfigError
  >;
  readonly authUsersLayer: Layer.Layer<AuthUsers, Config.ConfigError>;
  readonly identityStoreLayer?: Layer.Layer<VersionedKeyValueStore>;
  readonly mode: "b2b" | "b2c";
  readonly orderPrograms: OrderHttpPrograms;
  readonly ordersLayer?: Layer.Layer<OrderQueries, Config.ConfigError>;
  readonly storefrontEnvironment: ReturnType<typeof keys>;
  readonly customerEnvironment: ReturnType<typeof customerAccountKeys>;
  readonly fetchApi?: typeof globalThis.fetch;
  readonly cartPoliciesLayer?: Layer.Layer<CartPolicies>;
  readonly productLayer?: Layer.Layer<ProductDiscovery>;
  readonly companyAccountsLayer?: Layer.Layer<
    CommerceBuyerAccounts,
    Config.ConfigError,
    ShopifyCustomerAccounts
  >;
}

const identityLayer = (dependencies: ShopifyHttpDependencies) =>
  Layer.effect(
    ShopifyHttpIdentity,
    Effect.gen(function* () {
      const identityRecords = yield* VersionedKeyValueStore;
      const verifier = yield* AccessTokenVerifier;
      const users = yield* AuthUsers;
      return {
        accessToken: (httpEffect, { credential }) =>
          Effect.gen(function* () {
            const incoming = yield* HttpServerRequest.HttpServerRequest;
            yield* HttpEffect.appendPreResponseHandler((_request, response) =>
              Effect.succeed(
                HttpServerResponse.setHeaders(response, {
                  "cache-control": "private, no-store",
                  "referrer-policy": "no-referrer",
                })
              )
            );
            const { authorization } = incoming.headers;
            if (!authorization || !/^Bearer [^\s,]+$/u.test(authorization)) {
              return yield* Effect.fail(unauthorized());
            }
            const authentication = yield* verifier
              .verify(Redacted.value(credential))
              .pipe(
                Effect.catchTags({
                  AccessTokenInvalid: () => Effect.fail(unauthorized()),
                  AccessTokenVerificationFailure: (error) =>
                    error.reason === "unavailable"
                      ? Effect.fail(unavailable())
                      : Effect.die(error),
                })
              );
            const headers = yield* Schema.decodeUnknownEffect(
              CommerceRequestHeaders
            )({
              "x-context-business-unit-id":
                incoming.headers["x-context-business-unit-id"],
              "x-context-locale": incoming.headers["x-context-locale"],
              "x-context-purchasing-context":
                incoming.headers["x-context-purchasing-context"],
            }).pipe(Effect.mapError(invalidInput));
            const companyId = headers["x-context-business-unit-id"];
            if (
              (dependencies.mode === "b2c" &&
                (companyId !== undefined ||
                  headers["x-context-purchasing-context"] === "company")) ||
              (dependencies.mode === "b2b" &&
                headers["x-context-purchasing-context"] === "personal")
            ) {
              return yield* Effect.fail(forbidden());
            }
            const store = resolveStore({ locale: headers["x-context-locale"] });
            const customerToken = incoming.headers["x-shopify-customer-token"];
            if (
              !customerToken ||
              customerToken.length > 16_384 ||
              /\s/u.test(customerToken)
            ) {
              return yield* Effect.fail(unauthorized());
            }
            const shopifyHeaders = new Headers();
            for (const name of [
              dependencies.storefrontEnvironment.SHOPIFY_BUYER_IP_HEADER,
              "user-agent",
              "accept-language",
            ]) {
              const value = incoming.headers[name];
              if (value !== undefined) {
                shopifyHeaders.set(name, value);
              }
            }
            const request = new Request(
              new URL(
                incoming.url,
                dependencies.customerEnvironment.SHOPIFY_STOREFRONT_ORIGIN
              ),
              { headers: shopifyHeaders }
            );
            const session = yield* mobileCustomerSession({
              accessToken: customerToken,
              authentication,
              fetchApi: dependencies.fetchApi,
              request,
              shopId: dependencies.customerEnvironment.SHOPIFY_SHOP_ID,
              store,
            }).pipe(
              Effect.provideService(AuthUsers, users),
              Effect.provideService(VersionedKeyValueStore, identityRecords),
              Effect.catchTags({
                AuthUserLookupFailure: (error) => {
                  if (error.reason === "notFound") {
                    return Effect.fail(unauthorized());
                  }
                  return error.reason === "unavailable"
                    ? Effect.fail(unavailable())
                    : Effect.die(error);
                },
                ShopifyCustomerSessionFailure: (error) =>
                  Effect.fail(
                    error.reason === "unavailable"
                      ? unavailable()
                      : unauthorized()
                  ),
              })
            );
            const memberships =
              dependencies.mode === "b2b"
                ? yield* CommerceBuyerAccounts.pipe(
                    Effect.flatMap((accounts) =>
                      accounts.listBusinessUnitMembershipsForCustomerInStore(
                        CommerceCustomerId.make(session.identity.customer.id),
                        store
                      )
                    ),
                    Effect.provide(
                      (
                        dependencies.companyAccountsLayer ??
                        companyBuyerAccountsLayer
                      ).pipe(Layer.provide(session.layer))
                    ),
                    Effect.catchTag("CommerceAccountUnavailable", () =>
                      Effect.fail(unavailable())
                    ),
                    Effect.catchTag("ConfigError", (error) => Effect.die(error))
                  )
                : [];
            if (
              companyId !== undefined &&
              !memberships.some(
                (membership) => membership.businessUnitId === companyId
              )
            ) {
              return yield* Effect.fail(forbidden());
            }
            return yield* httpEffect.pipe(
              Effect.provideService(ShopifyHttpSession, {
                companyLocationId: companyId,
                customerAccountsLayer: session.layer,
                headers: request.headers,
                identity: session.identity,
                memberships,
                mode: dependencies.mode,
                store,
              }),
              Effect.provide(
                (
                  dependencies.permissionAdapterLayer ??
                  accessTokenPermissionAdapterLayer
                )(authentication)
              )
            );
          }),
      };
    })
  );

const buyerLayer = (dependencies: ShopifyHttpDependencies) =>
  Layer.succeed(ShopifyHttpBuyer, (httpEffect) =>
    Effect.gen(function* () {
      const session = yield* ShopifyHttpSession;
      const { store } = session;
      const membership = session.memberships.find(
        (entry) => entry.businessUnitId === session.companyLocationId
      );
      if (
        session.mode === "b2b" &&
        (!membership || session.companyLocationId === undefined)
      ) {
        return yield* Effect.fail(forbidden());
      }
      const principal =
        membership === undefined
          ? new B2CPurchasingPrincipal({
              authUserId: AuthUserId.make(session.identity.authUserId),
              customerId: CommerceCustomerId.make(session.identity.customer.id),
            })
          : new CustomerCommercePrincipal({
              authUserId: AuthUserId.make(session.identity.authUserId),
              businessUnitId: membership.businessUnitId,
              businessUnitKey: membership.businessUnitKey,
              customerId: CommerceCustomerId.make(session.identity.customer.id),
              roles: membership.roles,
            });
      const { customer } = session.identity;
      const context = Layer.succeed(CommerceContext, {
        customerPrincipal: () => Effect.succeed(principal),
        customerProfile: () =>
          Effect.succeed(
            new CommerceCustomerProfile({
              customerId: principal.customerId,
              email: Redacted.make(customer.email, { label: "email" }),
              firstName:
                customer.firstName === null
                  ? undefined
                  : Redacted.make(customer.firstName, { label: "personName" }),
              lastName:
                customer.lastName === null
                  ? undefined
                  : Redacted.make(customer.lastName, { label: "personName" }),
            })
          ),
        principal,
        store,
      });
      const client = ShopifyStorefrontClient.layerWith({
        environment: dependencies.storefrontEnvironment,
        fetchApi: dependencies.fetchApi,
        requestHeaders: Effect.succeed(session.headers),
      });
      const services = Layer.mergeAll(
        context,
        client,
        (
          dependencies.productLayer ??
          (session.mode === "b2b"
            ? companyProductDiscoveryLayer
            : productDiscoveryLayer)
        ).pipe(
          Layer.provide(context),
          Layer.provide(client),
          Layer.provide(session.customerAccountsLayer)
        )
      );
      return yield* httpEffect.pipe(Effect.provide(services));
    })
  );

const cartLayer = (dependencies: ShopifyHttpDependencies) =>
  Layer.succeed(ShopifyHttpCart, (httpEffect) =>
    Effect.gen(function* () {
      const session = yield* ShopifyHttpSession;
      const context = yield* CommerceContext;
      const client = yield* ShopifyStorefrontClient;
      const incoming = yield* HttpServerRequest.HttpServerRequest;
      const cartSession = yield* openCartHttpSession({
        companyLocationId: session.companyLocationId,
        encoded: incoming.headers[CART_SESSION_HEADER],
        scope: session.identity.scope,
        secret:
          dependencies.customerEnvironment.SHOPIFY_CUSTOMER_SESSION_SECRET,
        store: context.store,
      }).pipe(
        Effect.mapError(() =>
          cartSessionInvalid.make({
            message:
              "The cart session is invalid, expired or belongs to another buying context.",
          })
        )
      );
      yield* HttpEffect.appendPreResponseHandler((_request, response) =>
        Effect.sync(() =>
          HttpServerResponse.setHeader(
            response,
            CART_SESSION_HEADER,
            cartSession.encode()
          )
        )
      );
      const storage = cartStorageLayerWith(
        Effect.succeed({
          accessToken: Effect.succeed(
            Redacted.value(session.identity.accessToken)
          ),
          companyLocationId: session.companyLocationId,
          customerId: session.identity.customer.id,
          scope: session.identity.scope,
          tokenFingerprint: createHash("sha256")
            .update(Redacted.value(session.identity.accessToken))
            .digest("hex"),
        })
      ).pipe(
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(CommerceContext, context),
            Layer.succeed(ShopifyStorefrontClient, client),
            cartSession.layer
          )
        )
      );
      const services = Layer.mergeAll(
        storage,
        CurrentCart.layerFromStorage.pipe(Layer.provideMerge(storage))
      ).pipe(
        Layer.provideMerge(dependencies.cartPoliciesLayer ?? CartPolicies.layer)
      );
      return yield* Effect.gen(function* () {
        const cart = yield* ShopifyCartSession;
        if (yield* cart.buyerSynchronizationPending) {
          yield* cart
            .synchronizeBuyer()
            .pipe(
              Effect.catchTag("CartProviderFailure", (error) =>
                error.reason === "unavailable"
                  ? Effect.fail(unavailable())
                  : Effect.die(error)
              )
            );
        }
        return yield* httpEffect;
      }).pipe(Effect.provide(services));
    })
  );

const cartHandlers = HttpApiBuilder.group(
  ShopifyCommerceHttpApi,
  "cart",
  (handlers) =>
    handlers
      .handle("current", () => cartHttpPrograms.current)
      .handle("addItem", ({ payload }) => cartHttpPrograms.addItem(payload))
      .handle("changeDiscountCode", ({ payload }) =>
        cartHttpPrograms.changeDiscountCode(payload)
      )
      .handle("setQuantity", ({ payload }) =>
        cartHttpPrograms.setQuantity(payload)
      )
      .handle("removeItem", ({ payload }) =>
        cartHttpPrograms.removeItem(payload)
      )
);
const checkoutHandlers = HttpApiBuilder.group(
  ShopifyCommerceHttpApi,
  "hostedCheckout",
  (handlers) =>
    handlers.handle("start", () =>
      checkoutDestination.pipe(
        Effect.map((checkoutUrl) => ({ checkoutUrl })),
        Effect.catchTags({
          CartPolicyFailure: (error) => Effect.die(error),
          CartProviderFailure: (error) =>
            error.reason === "unavailable"
              ? Effect.fail(unavailable())
              : Effect.die(error),
          ShopifyCheckoutUnavailable: (error) =>
            Effect.fail(
              checkoutUnavailable.make({
                message: "Adjust the cart before starting checkout.",
                reason: error.reason,
              })
            ),
        })
      )
    )
);

export const makeShopifyHttpHandler = (
  dependencies: ShopifyHttpDependencies
) => {
  const orders = orderHttpPrograms(dependencies.orderPrograms);
  return HttpRouter.toWebHandler(
    HttpApiBuilder.layer(ShopifyCommerceHttpApi).pipe(
      Layer.provide(
        HttpApiBuilder.group(ShopifyCommerceHttpApi, "orders", (handlers) =>
          handlers
            .handle("list", ({ query }) => orders.list(query))
            .handle("detail", ({ params, query }) =>
              orders.detail(params.id, query)
            )
        )
      ),
      Layer.provide(orderHttpQueriesLayer),
      Layer.provide(dependencies.ordersLayer ?? orderQueriesLayer),
      Layer.provide(cartHandlers),
      Layer.provide(checkoutHandlers),
      Layer.provide(
        HttpApiBuilder.group(ShopifyCommerceHttpApi, "catalog", (handlers) =>
          handlers
            .handle("list", ({ query }) => productHttpPrograms.list(query))
            .handle("detail", ({ params }) =>
              productHttpPrograms.detail(params.slug)
            )
        )
      ),
      Layer.provide(
        HttpApiBuilder.group(ShopifyCommerceHttpApi, "companies", (handlers) =>
          handlers.handle("list", () =>
            ShopifyHttpSession.pipe(
              Effect.map((session) => session.memberships)
            )
          )
        )
      ),
      Layer.provide(
        HttpApiMiddleware.layerSchemaErrorTransform(
          ShopifyHttpSchemaErrors,
          (error) => Effect.fail(invalidInput(error.cause))
        )
      ),
      Layer.provide(buyerLayer(dependencies)),
      Layer.provide(cartLayer(dependencies)),
      Layer.provide(
        identityLayer(dependencies).pipe(
          Layer.provide(
            dependencies.identityStoreLayer ??
              versionedKeyValueStoreLayer({ container: "identities" })
          )
        )
      ),
      Layer.provide(unexpectedHttpErrorsLayer),
      Layer.provide(dependencies.authenticationLayer),
      Layer.provide(dependencies.authUsersLayer),
      Layer.provide(HttpServer.layerServices)
    ),
    { disableLogger: true }
  );
};
