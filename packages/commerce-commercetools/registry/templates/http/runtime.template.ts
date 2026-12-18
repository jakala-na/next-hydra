/*{% echo imports %}*/
import { accessTokenVerifierLayer } from "@repo/auth/access-token";

/*{% if enabled.blended %}*/
/*{% echo slots.blended | prepend: 'export const { CommerceBaseApp, purchasingMode, orderPrograms } = ' | append: ';' %}*/
/*{% else %}*/
import { makeCommerceBaseApp } from "@repo/commerce-core/runtime/make-commerce-base-app";
import type { CommerceBaseStableServices } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import {
  /*{% if enabled.hosted %}*/
  commercetoolsClientsLayer,
  /*{% else %}*/
  cartsLayer,
  /*{% endif %}*/
  cartPoliciesLayer,
  commerceAccountsLayer,
  productDiscoveryLayer,
} from "@repo/commerce-provider/provider";
import { Layer } from "effect";

/*{% if enabled.company %}*/
import {
  findOrderDetail as companyDetail,
  listOrders as companyOrders,
} from "@repo/commerce-b2b/orders/programs";
/*{% else %}*/
import { b2cPurchasingContextLayer } from "@repo/commerce-b2c/commerce-context";
import {
  findOrderDetail as personalDetail,
  listOrders as personalOrders,
} from "@repo/commerce-b2c/orders/programs";
/*{% endif %}*/

export const orderPrograms = {
  /*{% if enabled.company %}*/
  company: { findOrderDetail: companyDetail, listOrders: companyOrders },
  /*{% else %}*/
  personal: { findOrderDetail: personalDetail, listOrders: personalOrders },
  /*{% endif %}*/
};

/*{% if enabled.company %}*/
export const purchasingMode = "b2b" as const;
/*{% else %}*/
/*{% echo 'export const purchasingMode = "b2c" as const;' %}*/
/*{% endif %}*/

/*{% if enabled.hosted %}*/
const cartsLayer = {/*{{ slots.hosted }}*/}.pipe(
  Layer.provide(commercetoolsClientsLayer)
);
/*{% endif %}*/

const commerceLayer: Layer.Layer<CommerceBaseStableServices> = Layer.mergeAll(
  Layer.orDie(cartPoliciesLayer),
  Layer.orDie(cartsLayer),
  Layer.orDie(commerceAccountsLayer)
);
export const CommerceBaseApp = makeCommerceBaseApp({
  /*{% if enabled.company %}*/
  /*{% echo slots.company | prepend: 'commerceContextLayer: ' | append: ',' %}*/
  /*{% else %}*/
  commerceContextLayer: b2cPurchasingContextLayer,
  /*{% endif %}*/
  currentCartLayer: (request) => CurrentCart.layer(request.currentCartCookie),
  layer: commerceLayer,
  productDiscoveryLayer: Layer.orDie(productDiscoveryLayer),
});
/*{% endif %}*/

export const storefrontHttp = {
  authenticationLayer: accessTokenVerifierLayer(),
  basePath: "/api/storefront",
} as const;
