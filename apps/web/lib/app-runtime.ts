import { identityUsersLayer } from "@repo/auth/identity-users";
import {
  companyMemberIdentityProjectionLayer,
  companyMemberInvitationsLayer as authCompanyMemberInvitationsLayer,
} from "@repo/auth/invitations";
import { storefrontRoleAssignmentsLayer } from "@repo/auth/permissions-server";
import { authSessionAdapterLayer } from "@repo/auth/server";
import { companyCommerceContextLayer } from "@repo/commerce-b2b/commerce-context";
import {
  findOrderDetail as companyOrderDetail,
  listOrders as companyOrders,
} from "@repo/commerce-b2b/orders/programs";
import { companyPermissionAdapterLayer } from "@repo/commerce-b2b/role-permissions";
import { makePurchasingCommerceContextLayer } from "@repo/commerce-b2c/commerce-context/purchasing-context";
import {
  findOrderDetail as personalOrderDetail,
  listOrders as personalOrders,
} from "@repo/commerce-b2c/orders/programs";
import { CheckoutPolicies } from "@repo/commerce-checkout/checkout-policy";
import "server-only";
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
  companyProfilesLayer,
  commerceCompanyMembershipsLayer,
  deliveryPlanningLayer,
  ordersLayer,
  productDiscoveryLayer,
} from "@repo/commerce-provider/provider";
import { companyInvitationsLayer } from "@repo/commerce-provider/registration";
import {
  CompanyInvitationPolicy,
  customerAccountMembersLayer,
} from "@repo/company-registration";
import { sentryEffectTelemetryLayer } from "@repo/observability/effect";
import { commercetoolsStripeCheckoutPaymentsLayer } from "@repo/payments-stripe/server/commercetools";
import { Layer, ManagedRuntime } from "effect";

import { currentAuthLayer } from "./current-auth";
import { nextRequestApiLayer } from "./next-request";
import { nextServerLayer } from "./next-server";

const storefrontPermissionAdapterLayer = companyPermissionAdapterLayer.pipe(
  Layer.provide(storefrontRoleAssignmentsLayer)
);

const commerceAccounts = Layer.orDie(commerceAccountsLayer);
const purchasingCommerceContextLayer = makePurchasingCommerceContextLayer(
  companyCommerceContextLayer
);

const checkoutPaymentsLayer = Layer.orDie(
  commercetoolsStripeCheckoutPaymentsLayer
);

const commerceLayer: Layer.Layer<CommerceBaseStableServices> = Layer.mergeAll(
  Layer.orDie(cartPoliciesLayer),
  Layer.orDie(cartsLayer.pipe(Layer.provide(commercetoolsClientsLayer))),
  commerceAccounts
);

export const CommerceBaseApp = makeCommerceBaseApp({
  commerceContextLayer: purchasingCommerceContextLayer,
  currentCartLayer: (request) => CurrentCart.layer(request.currentCartCookie),
  layer: commerceLayer,
  productDiscoveryLayer: Layer.orDie(productDiscoveryLayer),
});

export const CommerceApp = makeCheckoutApp({
  addressBookLayer: Layer.orDie(addressBookLayer),
  checkoutPaymentsLayer,
  checkoutPoliciesLayer: CheckoutPolicies.layer,
  commerce: CommerceBaseApp,
  deliveryPlanningLayer: Layer.orDie(
    deliveryPlanningLayer.pipe(Layer.provide(commercetoolsClientsLayer))
  ),
  ordersLayer: Layer.orDie(
    ordersLayer.pipe(Layer.provide(commercetoolsClientsLayer))
  ),
});

const customerAccountMembers = customerAccountMembersLayer.pipe(
  Layer.provide(
    Layer.mergeAll(
      Layer.orDie(authCompanyMemberInvitationsLayer),
      CompanyInvitationPolicy.layer.pipe(
        Layer.provide(storefrontPermissionAdapterLayer)
      ),
      Layer.orDie(companyInvitationsLayer),
      commerceAccounts,
      Layer.orDie(companyMemberIdentityProjectionLayer),
      Layer.orDie(identityUsersLayer)
    )
  )
);

export const appLayer = Layer.mergeAll(
  Layer.orDie(additionalCommerceServicesLayer),
  orderQueriesLayer.pipe(Layer.provide(commercetoolsClientsLayer), Layer.orDie),
  storefrontPermissionAdapterLayer,
  CommerceApp.layer,
  Layer.orDie(customerProfilesLayer),
  Layer.orDie(companyProfilesLayer),
  authSessionAdapterLayer,
  Layer.orDie(commerceCompanyMembershipsLayer),
  customerAccountMembers,
  currentAuthLayer,
  nextRequestApiLayer,
  nextServerLayer,
  sentryEffectTelemetryLayer
);

export const AppRuntime = ManagedRuntime.make(appLayer);

export const purchasingMode = "blended" as const;

export const orderPrograms = {
  company: { findOrderDetail: companyOrderDetail, listOrders: companyOrders },
  personal: {
    findOrderDetail: personalOrderDetail,
    listOrders: personalOrders,
  },
};
