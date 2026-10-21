import { companyCommerceContextLayer } from "@repo/commerce-b2b/commerce-context";
import { makeExplicitPurchasingCommerceContextLayer } from "@repo/commerce-b2c/commerce-context/purchasing-context";
import { CheckoutPolicies } from "@repo/commerce-checkout/checkout-policy";
import { makeCheckoutApp } from "@repo/commerce-checkout/runtime";
import { makeCommerceBaseApp } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { CartPolicies } from "@repo/commerce-core/services/cart-policies";
import {
  addressBookLayer,
  cartsLayer,
  commercetoolsClientsLayer,
  commerceAccountsLayer,
  deliveryPlanningLayer,
  ordersLayer,
  productDiscoveryLayer,
} from "@repo/commerce-provider/provider";
import { commercetoolsStripeCheckoutPaymentsLayer } from "@repo/payments-stripe/server/commercetools";
import { Layer } from "effect";

const checkoutPaymentsLayer = Layer.orDie(
  commercetoolsStripeCheckoutPaymentsLayer
);

const commerce = makeCommerceBaseApp({
  cartPoliciesLayer: CartPolicies.layer,
  cartsLayer: cartsLayer.pipe(Layer.provide(commercetoolsClientsLayer)),
  commerceAccountsLayer,
  commerceContextLayer: makeExplicitPurchasingCommerceContextLayer(
    companyCommerceContextLayer
  ),
  productDiscoveryLayer,
});

export const commerceApp = makeCheckoutApp({
  addressBookLayer,
  checkoutPaymentsLayer,
  checkoutPoliciesLayer: CheckoutPolicies.layer,
  commerce,
  deliveryPlanningLayer: deliveryPlanningLayer.pipe(
    Layer.provide(commercetoolsClientsLayer)
  ),
  ordersLayer: ordersLayer.pipe(Layer.provide(commercetoolsClientsLayer)),
});
