import type { PermissionAdapter } from "@repo/auth-contract/permissions";
import { CommerceBusinessUnitMembership } from "@repo/commerce-core/domain/commerce-account";
import { makeCartApiGroup } from "@repo/commerce-core/http/cart-api";
import { CommerceRequestHeaders } from "@repo/commerce-core/http/commerce-request";
import { makeOrderApiGroup } from "@repo/commerce-core/http/order-api";
import { makeProductApiGroup } from "@repo/commerce-core/http/product-api";
import type { ProductDiscovery } from "@repo/commerce-core/product/product-discovery";
import type { CartPolicies } from "@repo/commerce-core/services/cart-policies";
import type { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import type { CurrentCart } from "@repo/commerce-core/services/current-cart";
import { InputInvalid, definePublicError } from "@repo/errors";
import { UnexpectedHttpErrors } from "@repo/errors/http";
import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSecurity,
  OpenApi,
} from "effect/http-api";

import type { ShopifyCartSession } from "../cart/session";
import type { ShopifyStorefrontClient } from "../client/storefront";
import type { ShopifyHttpSession } from "./session";

export const ShopifyCommerceRequestHeaders = Schema.Struct({
  ...CommerceRequestHeaders.fields,
  "x-commerce-cart-session": Schema.optional(Schema.NonEmptyString),
  "x-shopify-customer-token": Schema.NonEmptyString,
});

export const commerceUnauthorized = definePublicError({
  category: "unauthenticated",
  code: "auth.unauthorized",
  fields: {},
  recovery: "reauthenticate",
  status: 401,
  tag: "CommerceApiUnauthorized",
});
export const commerceForbidden = definePublicError({
  category: "forbidden",
  code: "commerce.accessDenied",
  fields: {},
  recovery: "request_access",
  status: 403,
  tag: "CommerceApiForbidden",
});
export const cartSessionInvalid = definePublicError({
  category: "conflict",
  code: "cart.sessionInvalid",
  fields: {},
  recovery: "refresh",
  status: 409,
  tag: "InvalidCartHttpSession",
});
export const commerceUnavailable = definePublicError({
  category: "unavailable",
  code: "commerce.unavailable",
  fields: {},
  recovery: "retry",
  status: 503,
  tag: "CommerceApiUnavailable",
});
export const checkoutUnavailable = definePublicError({
  category: "conflict",
  code: "checkout.unavailable",
  fields: { reason: Schema.Literals(["emptyCart", "cartPolicy"]) },
  recovery: "refresh",
  status: 409,
  tag: "ShopifyCheckoutUnavailable",
});

export class ShopifyHttpIdentity extends HttpApiMiddleware.Service<
  ShopifyHttpIdentity,
  {
    readonly provides: ShopifyHttpSession | PermissionAdapter;
    readonly requires: never;
  }
>()("@repo/commerce-shopify/http/Identity", {
  error: [
    InputInvalid,
    commerceUnauthorized.schema,
    commerceForbidden.schema,
    commerceUnavailable.schema,
  ],
  security: { accessToken: HttpApiSecurity.bearer },
}) {}

export class ShopifyHttpBuyer extends HttpApiMiddleware.Service<
  ShopifyHttpBuyer,
  {
    readonly provides:
      | CommerceContext
      | ProductDiscovery
      | ShopifyStorefrontClient;
    readonly requires: ShopifyHttpSession;
  }
>()("@repo/commerce-shopify/http/Buyer", {
  error: [commerceForbidden.schema, commerceUnavailable.schema],
}) {}

export class ShopifyHttpCart extends HttpApiMiddleware.Service<
  ShopifyHttpCart,
  {
    readonly provides: CurrentCart | ShopifyCartSession | CartPolicies;
    readonly requires:
      | ShopifyHttpSession
      | CommerceContext
      | ShopifyStorefrontClient;
  }
>()("@repo/commerce-shopify/http/Cart", {
  error: [cartSessionInvalid.schema, commerceUnavailable.schema],
}) {}

export class ShopifyHttpSchemaErrors extends HttpApiMiddleware.Service<ShopifyHttpSchemaErrors>()(
  "@repo/commerce-shopify/http/SchemaErrors",
  { error: InputInvalid }
) {}

export class ShopifyCheckoutApiGroup extends HttpApiGroup.make("hostedCheckout")
  .add(
    HttpApiEndpoint.post("start", "/checkout/start", {
      error: [checkoutUnavailable.schema, commerceUnavailable.schema],
      headers: ShopifyCommerceRequestHeaders,
      success: Schema.Struct({ checkoutUrl: Schema.NonEmptyString }),
    })
  )
  .middleware(ShopifyHttpCart)
  .middleware(ShopifyHttpBuyer) {}

export class ShopifyCompaniesApiGroup extends HttpApiGroup.make(
  "companies"
).add(
  HttpApiEndpoint.get("list", "/companies", {
    headers: ShopifyCommerceRequestHeaders,
    success: Schema.Array(CommerceBusinessUnitMembership),
  })
) {}

/** Package-owned transport schema; native and web clients consume the same HTTP contract. */
export class ShopifyCommerceHttpApi extends HttpApi.make(
  "shopify-commerce-http-api"
)
  .add(
    makeCartApiGroup(ShopifyCommerceRequestHeaders)
      .middleware(ShopifyHttpCart)
      .middleware(ShopifyHttpBuyer),
    makeProductApiGroup(ShopifyCommerceRequestHeaders).middleware(
      ShopifyHttpBuyer
    ),
    makeOrderApiGroup(ShopifyCommerceRequestHeaders).middleware(
      ShopifyHttpBuyer
    ),
    ShopifyCheckoutApiGroup,
    ShopifyCompaniesApiGroup
  )
  .middleware(ShopifyHttpSchemaErrors)
  .middleware(ShopifyHttpIdentity)
  .middleware(UnexpectedHttpErrors)
  .prefix("/api/storefront")
  .annotateMerge(
    OpenApi.annotations({ title: "Storefront API", version: "1.0.0" })
  ) {}
