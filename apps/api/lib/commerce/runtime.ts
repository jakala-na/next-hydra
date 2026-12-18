import { companyCommerceContextLayer } from "@repo/commerce-b2b/commerce-context";
import {
  findOrderDetail as companyOrderDetail,
  listOrders as companyOrders,
} from "@repo/commerce-b2b/orders/programs";
import { companyTokenPermissionAdapterLayer } from "@repo/commerce-b2b/role-permissions";
import { makeExplicitPurchasingCommerceContextLayer } from "@repo/commerce-b2c/commerce-context/purchasing-context";
import {
  findOrderDetail as personalOrderDetail,
  listOrders as personalOrders,
} from "@repo/commerce-b2c/orders/programs";
import { CheckoutPolicies } from "@repo/commerce-checkout/checkout-policy";
import { makeCheckoutApp } from "@repo/commerce-checkout/runtime";
import { makeCommerceBaseApp } from "@repo/commerce-core/runtime/make-commerce-base-app";
import type { CommerceBaseStableServices } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import { makeCommerceHttpHandler } from "@repo/commerce-provider/http/runtime";
import {
  addressBookLayer,
  cartsLayer,
  cartPoliciesLayer,
  commercetoolsClientsLayer,
  commerceAccountsLayer,
  deliveryPlanningLayer,
  ordersLayer,
  productDiscoveryLayer,
} from "@repo/commerce-provider/provider";
import { commercetoolsStripeCheckoutPaymentsLayer } from "@repo/payments-stripe/server/commercetools";
import { Layer } from "effect";

import { apiAuthenticationLayer } from "../auth/runtime";

const checkoutPaymentsLayer = Layer.orDie(
  commercetoolsStripeCheckoutPaymentsLayer
);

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

export const commerceApp = makeCheckoutApp({
  addressBookLayer,
  checkoutPaymentsLayer,
  checkoutPoliciesLayer: CheckoutPolicies.layer,
  commerce: commerceBaseApp,
  deliveryPlanningLayer: deliveryPlanningLayer.pipe(
    Layer.provide(commercetoolsClientsLayer)
  ),
  ordersLayer: ordersLayer.pipe(Layer.provide(commercetoolsClientsLayer)),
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

const commerceHttp = makeCommerceHttpHandler({
  authenticationLayer: apiAuthenticationLayer,
  commerceApp: commerceBaseApp,
  orderPrograms: commerceHttpRuntime.orderPrograms,
  permissionAdapterLayer: companyTokenPermissionAdapterLayer,
  purchasingMode: "blended",
});

export const commerceHttpHandler = async (
  request: Request
): Promise<Response> => await commerceHttp.handler(request);
