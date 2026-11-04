import {
  findOrderDetail as personalOrderDetail,
  listOrders as personalOrders,
} from "@repo/commerce-b2c/orders/programs";
/*{% echo imports %}*/
import "server-only";
import { additionalCommerceServicesLayer } from "@repo/commerce-provider/additional-services";

export const purchasingMode = "b2c" as const;
import { authSessionAdapterLayer } from "@repo/auth/server";
import { guestB2CPurchasingContextLayer } from "@repo/commerce-b2c/commerce-context";
import { makeCommerceBaseApp } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { CartPolicies } from "@repo/commerce-core/services/cart-policies";
import {
  ShopifyStorefrontClient,
  currentCartLayer,
  productDiscoveryLayer,
} from "@repo/commerce-provider/provider";
import { sentryEffectTelemetryLayer } from "@repo/observability/effect";
import { Layer, ManagedRuntime } from "effect";

import { currentAuthLayer } from "./current-auth";
import { nextRequestApiLayer } from "./next-request";
import { nextServerLayer } from "./next-server";

export const CommerceApp = makeCommerceBaseApp({
  layer: Layer.mergeAll(
    CartPolicies.layer,
    ShopifyStorefrontClient.layer,
    nextRequestApiLayer
  ),
  commerceContextLayer: guestB2CPurchasingContextLayer,
  currentCartLayer: () => currentCartLayer,
  productDiscoveryLayer,
});
export const appLayer = Layer.mergeAll(
  Layer.orDie(additionalCommerceServicesLayer),
  CommerceApp.layer,
  authSessionAdapterLayer,
  currentAuthLayer,
  nextServerLayer,
  sentryEffectTelemetryLayer
).pipe({/*{{ slots.services }}*/});
export const AppRuntime = ManagedRuntime.make(appLayer);

export const orderPrograms = {
  personal: {
    findOrderDetail: personalOrderDetail,
    listOrders: personalOrders,
  },
};
