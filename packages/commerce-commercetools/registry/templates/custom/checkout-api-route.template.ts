/*{% echo imports %}*/
import { accessTokenVerifierLayer } from "@repo/auth/access-token";
import { CheckoutPolicies } from "@repo/commerce-checkout/checkout-policy";
import { makeCheckoutHttpHandler } from "@repo/commerce-checkout/http/runtime";
import { makeCheckoutApp } from "@repo/commerce-checkout/runtime";
import {
  addressBookLayer,
  commercetoolsClientsLayer,
  deliveryPlanningLayer,
  ordersLayer,
} from "@repo/commerce-provider/provider";
import {
  commercetoolsStripeCardCheckoutPaymentsLayer,
  commercetoolsStripeCheckoutPaymentsLayer,
} from "@repo/payments-stripe/server/commercetools";
import { Layer } from "effect";

import { CommerceBaseApp, purchasingMode } from "@/lib/http-commerce";

const payments = {
  b2b: commercetoolsStripeCheckoutPaymentsLayer,
  b2c: commercetoolsStripeCardCheckoutPaymentsLayer,
  blended: commercetoolsStripeCheckoutPaymentsLayer,
};

const commerceApp = makeCheckoutApp({
  addressBookLayer: Layer.orDie(addressBookLayer),
  checkoutPaymentsLayer: Layer.orDie(payments[purchasingMode]),
  checkoutPoliciesLayer: CheckoutPolicies.layer,
  commerce: CommerceBaseApp,
  deliveryPlanningLayer: Layer.orDie(
    deliveryPlanningLayer.pipe(Layer.provide(commercetoolsClientsLayer))
  ),
  ordersLayer: Layer.orDie(
    ordersLayer.pipe(Layer.provide(commercetoolsClientsLayer))
  ),
});

const checkout = makeCheckoutHttpHandler({
  authenticationLayer: accessTokenVerifierLayer(),
  basePath: "/api",
  commerceApp,
});

export const GET = async (request: Request) => await checkout.handler(request);
export const POST = GET;
