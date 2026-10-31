import { makeCartApiGroup } from "@repo/commerce-core/http/cart-api";
import { CommerceRequestHeaders } from "@repo/commerce-core/http/commerce-request";
import { makeProductApiGroup } from "@repo/commerce-core/http/product-api";
import type { CommerceBaseRequestServices } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { definePublicError, InputInvalid } from "@repo/errors";
import {
  HttpApi,
  HttpApiMiddleware,
  HttpApiSecurity,
  OpenApi,
} from "effect/http-api";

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
export const commerceUnavailable = definePublicError({
  category: "unavailable",
  code: "commerce.unavailable",
  fields: {},
  recovery: "retry",
  status: 503,
  tag: "CommerceApiUnavailable",
});

export class CommerceHttpSession extends HttpApiMiddleware.Service<
  CommerceHttpSession,
  {
    readonly provides: CommerceBaseRequestServices;
    readonly requires: never;
  }
>()("@repo/commerce-commercetools/http/Session", {
  error: [
    InputInvalid,
    commerceUnauthorized.schema,
    commerceForbidden.schema,
    commerceUnavailable.schema,
  ],
  security: { accessToken: HttpApiSecurity.bearer },
}) {}

export class CommerceHttpSchemaErrors extends HttpApiMiddleware.Service<CommerceHttpSchemaErrors>()(
  "@repo/commerce-commercetools/http/SchemaErrors",
  { error: InputInvalid }
) {}

const optionalAccessToken = OpenApi.annotations({
  transform: (operation) => {
    const security: unknown[] = [{}];
    const configured: unknown = operation.security;
    if (Array.isArray(configured)) {
      for (const requirement of configured) {
        security.push(requirement);
      }
    }
    return { ...operation, security };
  },
});

/** Context and authentication are shared by catalog reads and cart mutations. */
export class CommercetoolsCommerceHttpApi extends HttpApi.make("commerce-api")
  .add(
    makeCartApiGroup(CommerceRequestHeaders)
      .middleware(CommerceHttpSession)
      .annotateEndpointsMerge(optionalAccessToken)
  )
  .add(
    makeProductApiGroup(CommerceRequestHeaders)
      .middleware(CommerceHttpSession)
      .annotateEndpointsMerge(optionalAccessToken)
  )
  .middleware(CommerceHttpSchemaErrors)
  .annotateMerge(
    OpenApi.annotations({ title: "Commerce", version: "1.0.0" })
  ) {}
