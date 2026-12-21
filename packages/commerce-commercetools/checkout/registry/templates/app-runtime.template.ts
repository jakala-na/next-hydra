/*{% echo imports %}*/
import { authSessionAdapterLayer } from "@repo/auth/server";
import { b2cPurchasingContextLayer } from "@repo/commerce-b2c/commerce-context";
import "server-only";
import {
  findOrderDetail as personalOrderDetail,
  listOrders as personalOrders,
} from "@repo/commerce-b2c/orders/programs";
import type { CommerceContextRequest } from "@repo/commerce-core/domain/commerce-request-context";
import type { CommerceRequestInput } from "@repo/commerce-core/runtime/commerce-request";
import { makeCommerceBaseApp } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import { additionalCommerceServicesLayer } from "@repo/commerce-provider/additional-services";
import { checkoutCartsLayer } from "@repo/commerce-provider/cart";
import { checkoutClientLive } from "@repo/commerce-provider/checkout/client";
import { orderQueriesLayer } from "@repo/commerce-provider/orders/queries";
import {
  addressBookLayer,
  cartPoliciesLayer,
  commercetoolsClientsLayer,
  commerceAccountsLayer,
  customerProfilesLayer,
  productDiscoveryLayer,
} from "@repo/commerce-provider/provider";
import { sentryEffectTelemetryLayer } from "@repo/observability/effect";
import { Effect, Layer, ManagedRuntime } from "effect";

import { currentAuthLayer } from "./current-auth";
import { nextRequestApiLayer } from "./next-request";
import { nextServerLayer } from "./next-server";

export const CommerceBaseApp = makeCommerceBaseApp({
  commerceContextLayer: b2cPurchasingContextLayer,
  currentCartLayer: (request) => CurrentCart.layer(request.currentCartCookie),
  layer: Layer.mergeAll(
    Layer.orDie(cartPoliciesLayer),
    Layer.orDie(
      checkoutCartsLayer.pipe(Layer.provide(commercetoolsClientsLayer))
    ),
    Layer.orDie(commerceAccountsLayer)
  ),
  productDiscoveryLayer: Layer.orDie(productDiscoveryLayer),
});

const requestLayer = (request: CommerceRequestInput) =>
  Layer.merge(
    CommerceBaseApp.requestLayer(request),
    Layer.orDie(addressBookLayer).pipe(
      Layer.provideMerge(CommerceBaseApp.contextLayer(request.context))
    )
  );

export const CommerceApp = {
  ...CommerceBaseApp,
  provideAddressBook: (request: CommerceContextRequest) =>
    Effect.provide(
      Layer.orDie(addressBookLayer).pipe(
        Layer.provideMerge(CommerceBaseApp.contextLayer(request))
      )
    ),
  requestLayer,
};

export const appLayer = Layer.mergeAll(
  Layer.orDie(additionalCommerceServicesLayer),
  orderQueriesLayer.pipe(Layer.provide(commercetoolsClientsLayer), Layer.orDie),
  CommerceBaseApp.layer,
  Layer.orDie(checkoutClientLive),
  Layer.orDie(customerProfilesLayer),
  authSessionAdapterLayer,
  currentAuthLayer,
  nextRequestApiLayer,
  nextServerLayer,
  sentryEffectTelemetryLayer
) /*{% if enabled.services %}*/
  .pipe({/*{{ slots.services }}*/}); /*{% endif %}*/
export const AppRuntime = ManagedRuntime.make(appLayer);

export const orderPrograms = {
  personal: {
    findOrderDetail: personalOrderDetail,
    listOrders: personalOrders,
  },
};

export const purchasingMode = "b2c" as const;
