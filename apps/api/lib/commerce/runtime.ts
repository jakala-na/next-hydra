import { companyCommerceContextLayer } from "@repo/commerce-b2b/commerce-context";
import {
  findOrderDetail as companyOrderDetail,
  listOrders as companyOrders,
} from "@repo/commerce-b2b/orders/programs";
import { makeExplicitPurchasingCommerceContextLayer } from "@repo/commerce-b2c/commerce-context/purchasing-context";
import {
  findOrderDetail as personalOrderDetail,
  listOrders as personalOrders,
} from "@repo/commerce-b2c/orders/programs";
import { makeCommerceBaseApp } from "@repo/commerce-core/runtime/make-commerce-base-app";
import type { CommerceBaseStableServices } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import {
  cartsLayer,
  cartPoliciesLayer,
  commercetoolsClientsLayer,
  commerceAccountsLayer,
  productDiscoveryLayer,
} from "@repo/commerce-provider/provider";
import { Layer } from "effect";

const commerceLayer: Layer.Layer<
  CommerceBaseStableServices,
  Layer.Error<typeof commerceAccountsLayer | typeof commercetoolsClientsLayer>
> = Layer.mergeAll(
  cartPoliciesLayer,
  cartsLayer.pipe(Layer.provide(commercetoolsClientsLayer)),
  commerceAccountsLayer
);

export const commerceBaseApp = makeCommerceBaseApp({
  commerceContextLayer: makeExplicitPurchasingCommerceContextLayer(
    companyCommerceContextLayer
  ),
  currentCartLayer: (request) => CurrentCart.layer(request.currentCartCookie),
  layer: commerceLayer,
  productDiscoveryLayer,
});

export const commerceHttpRuntime = {
  CommerceBaseApp: commerceBaseApp,
  orderPrograms: {
    company: { findOrderDetail: companyOrderDetail, listOrders: companyOrders },
    personal: {
      findOrderDetail: personalOrderDetail,
      listOrders: personalOrders,
    },
  },
  purchasingMode: "blended" as const,
};
