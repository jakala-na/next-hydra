import { authSessionAdapterLayer } from "@repo/auth/server";
/*{% echo imports %}*/
import "server-only";
/*{% if enabled.company %}*/
import {
  findOrderDetail as companyOrderDetail,
  listOrders as companyOrders,
} from "@repo/commerce-b2b/orders/programs";
/*{% else %}*/
import {
  findOrderDetail as personalOrderDetail,
  listOrders as personalOrders,
} from "@repo/commerce-b2c/orders/programs";
/*{% endif %}*/
import { CheckoutPolicies } from "@repo/commerce-checkout/checkout-policy";
import { makeCheckoutApp } from "@repo/commerce-checkout/runtime";
import { makeCommerceBaseApp } from "@repo/commerce-core/runtime/make-commerce-base-app";
import type { CommerceBaseStableServices } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import { additionalCommerceServicesLayer } from "@repo/commerce-provider/additional-services";
import { orderQueriesLayer } from "@repo/commerce-provider/orders/queries";
import {
  addressBookLayer,
  cartsLayer,
  cartPoliciesLayer,
  commercetoolsClientsLayer,
  commerceAccountsLayer,
  customerProfilesLayer,
  deliveryPlanningLayer,
  ordersLayer,
  productDiscoveryLayer,
} from "@repo/commerce-provider/provider";
import { sentryEffectTelemetryLayer } from "@repo/observability/effect";
import { Layer, ManagedRuntime } from "effect";

import { currentAuthLayer } from "./current-auth";
import { nextRequestApiLayer } from "./next-request";
import { nextServerLayer } from "./next-server";

const commerceLayer: Layer.Layer<CommerceBaseStableServices> = Layer.mergeAll(
  Layer.orDie(cartPoliciesLayer),
  Layer.orDie(cartsLayer),
  Layer.orDie(commerceAccountsLayer)
);

export const CommerceBaseApp = makeCommerceBaseApp({
  commerceContextLayer: {/*{{ slots.purchasingContext }}*/},
  currentCartLayer: (request) => CurrentCart.layer(request.currentCartCookie),
  layer: commerceLayer,
  productDiscoveryLayer: Layer.orDie(productDiscoveryLayer),
});

export const CommerceApp = makeCheckoutApp({
  addressBookLayer: Layer.orDie(addressBookLayer),
  checkoutPaymentsLayer: Layer.orDie({/*{{ slots.checkoutPayments }}*/}),
  checkoutPoliciesLayer: CheckoutPolicies.layer,
  commerce: CommerceBaseApp,
  deliveryPlanningLayer: Layer.orDie(
    deliveryPlanningLayer.pipe(Layer.provide(commercetoolsClientsLayer))
  ),
  ordersLayer: Layer.orDie(
    ordersLayer.pipe(Layer.provide(commercetoolsClientsLayer))
  ),
});

/*{% if enabled.company %}*/
import { companyPermissionAdapterLayer } from "@repo/commerce-b2b/role-permissions";
import { withCompanyMemberIdentityProjection } from "@repo/commerce-provider/registration";
const [
  companyRoleSource,
  identityUsers,
  authMemberships,
  invitations,
  roleAssignments,
] = [{/*{{ slots.companyAuth }}*/}] as const;
const companyPermissions = companyPermissionAdapterLayer.pipe(
  Layer.provide(companyRoleSource)
);
const companyServices = {/*{{ slots.company }}*/}.pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      companyPermissions,
      identityUsers,
      invitations,
      withCompanyMemberIdentityProjection(authMemberships, roleAssignments)
    )
  ),
  Layer.orDie
);
/*{% endif %}*/

export const appLayer = Layer.mergeAll(
  Layer.orDie(additionalCommerceServicesLayer),
  orderQueriesLayer.pipe(Layer.provide(commercetoolsClientsLayer), Layer.orDie),
  CommerceApp.layer,
  Layer.orDie(customerProfilesLayer),
  /*{% if enabled.company %}*/
  companyServices,
  companyPermissions,
  /*{% endif %}*/
  authSessionAdapterLayer,
  currentAuthLayer,
  nextRequestApiLayer,
  nextServerLayer,
  sentryEffectTelemetryLayer
) /*{% if enabled.services %}*/
  .pipe({/*{{ slots.services }}*/}); /*{% endif %}*/
export const AppRuntime = ManagedRuntime.make(appLayer);
/*{% if enabled.company %}*/ export const companyMemberInvitationRuntime =
  AppRuntime; /*{% endif %}*/

export const orderPrograms = {
  /*{% if enabled.company %}*/
  company: { findOrderDetail: companyOrderDetail, listOrders: companyOrders },
  /*{% else %}*/
  personal: {
    findOrderDetail: personalOrderDetail,
    listOrders: personalOrders,
  },
  /*{% endif %}*/
};

/*{% if enabled.company %}*/
export const purchasingMode = "b2b" as const;
/*{% else %}*/
/*{% echo 'export const purchasingMode = "b2c" as const;' %}*/
/*{% endif %}*/
