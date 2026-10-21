import type {
  CommerceContextRequest,
  CommerceRequestContextNotFound,
} from "@repo/commerce-core/domain/commerce-request-context";
import type { ProductDiscovery } from "@repo/commerce-core/product/product-discovery";
import type { Carts } from "@repo/commerce-core/services/carts";
import type {
  CommerceAccountUnavailable,
  CommerceAccounts,
} from "@repo/commerce-core/services/commerce-accounts";
import type { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { Effect, Layer } from "effect";

import type { CartPolicies } from "../services/cart-policies";
import { CurrentCart } from "../services/current-cart";
import type { CommerceRequestInput } from "./commerce-request";

export type CommerceBaseRequestServices =
  | CommerceContext
  | CurrentCart
  | ProductDiscovery;

export type CommerceBaseStableServices =
  | CartPolicies
  | Carts
  | CommerceAccounts;

export type CommerceRequestProvisionError =
  | CommerceAccountUnavailable
  | CommerceRequestContextNotFound;

export type CommerceContextLayer = (
  request: CommerceContextRequest
) => Layer.Layer<
  CommerceContext,
  CommerceRequestProvisionError,
  CommerceAccounts
>;

export interface CommerceBaseAppBindings<
  CartPoliciesError,
  CartsError,
  CommerceAccountsError,
  ProductDiscoveryError,
> {
  readonly commerceContextLayer: CommerceContextLayer;
  readonly cartPoliciesLayer: Layer.Layer<CartPolicies, CartPoliciesError>;
  readonly cartsLayer: Layer.Layer<Carts, CartsError>;
  readonly commerceAccountsLayer: Layer.Layer<
    CommerceAccounts,
    CommerceAccountsError
  >;
  readonly productDiscoveryLayer: Layer.Layer<
    ProductDiscovery,
    ProductDiscoveryError,
    CommerceContext
  >;
}

export interface CommerceBaseApplication<LayerError, ProvisionError> {
  readonly layer: Layer.Layer<CommerceBaseStableServices, LayerError>;
  readonly contextLayer: CommerceContextLayer;
  readonly requestLayer: (
    request: CommerceRequestInput
  ) => Layer.Layer<
    CommerceBaseRequestServices,
    ProvisionError,
    CommerceBaseStableServices
  >;
  readonly provide: (
    request: CommerceRequestInput
  ) => <A, E>(
    program: Effect.Effect<
      A,
      E,
      CommerceBaseRequestServices | CommerceBaseStableServices
    >
  ) => Effect.Effect<A, E | ProvisionError, CommerceBaseStableServices>;
}

/** Shared commerce has no payment, order-placement or checkout-step dependencies. */
export const makeCommerceBaseApp = <
  CartPoliciesError,
  CartsError,
  CommerceAccountsError,
  ProductDiscoveryError,
>(
  bindings: CommerceBaseAppBindings<
    CartPoliciesError,
    CartsError,
    CommerceAccountsError,
    ProductDiscoveryError
  >
): CommerceBaseApplication<
  CartPoliciesError | CartsError | CommerceAccountsError,
  ProductDiscoveryError | CommerceRequestProvisionError
> => {
  const requestLayer = (request: CommerceRequestInput) => {
    const context = bindings.commerceContextLayer(request.context);
    return Layer.mergeAll(
      context,
      CurrentCart.layer(request.currentCartCookie).pipe(
        Layer.provideMerge(context)
      ),
      bindings.productDiscoveryLayer.pipe(Layer.provideMerge(context))
    );
  };

  return {
    contextLayer: bindings.commerceContextLayer,
    layer: Layer.mergeAll(
      bindings.cartPoliciesLayer,
      bindings.cartsLayer,
      bindings.commerceAccountsLayer
    ),
    provide: (request) => Effect.provide(requestLayer(request)),
    requestLayer,
  };
};
