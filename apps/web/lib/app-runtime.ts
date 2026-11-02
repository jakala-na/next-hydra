import { identityUsersLayer } from "@repo/auth/identity-users";
import {
  companyMemberIdentityProjectionLayer,
  companyMemberInvitationsLayer as authCompanyMemberInvitationsLayer,
} from "@repo/auth/invitations";
import { storefrontPermissionAdapterLayer } from "@repo/auth/permissions-server";
import { authSessionAdapterLayer } from "@repo/auth/server";
import { companyCommerceContextLayer } from "@repo/commerce-b2b/commerce-context";
import {
  findOrderDetail as companyOrderDetail,
  listOrders as companyOrders,
} from "@repo/commerce-b2b/orders/programs";
import { makePurchasingCommerceContextLayer } from "@repo/commerce-b2c/commerce-context/purchasing-context";
import "server-only";
import {
  findOrderDetail as personalOrderDetail,
  listOrders as personalOrders,
} from "@repo/commerce-b2c/orders/programs";
import { CheckoutPolicies } from "@repo/commerce-checkout/checkout-policy";
import { makeCheckoutApp } from "@repo/commerce-checkout/runtime";
import { makeCommerceBaseApp } from "@repo/commerce-core/runtime/make-commerce-base-app";
import type { CommerceBaseStableServices } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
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
import {
  DEFAULT_COMPANY_MEMBER_INVITATION_CONTAINER,
  versionedKeyValueStoreLayer,
} from "@repo/commerce-provider/versioned-store";
import {
  CompanyInvitationPolicy,
  CompanyMemberInvitationRecords,
  companyMemberRemovalRecordsLayerStorage,
  customerAccountMembersLayer,
} from "@repo/company-registration";
import { sentryEffectTelemetryLayer } from "@repo/observability/effect";
import { commercetoolsStripeCheckoutPaymentsLayer } from "@repo/payments-stripe/server/commercetools";
import { Config, Effect, Layer, ManagedRuntime } from "effect";

import { currentAuthLayer } from "./current-auth";
import { nextRequestApiLayer } from "./next-request";
import { nextServerLayer } from "./next-server";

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

const companyMemberInvitationRecordsLayer = Layer.unwrap(
  Config.String("COMPANY_MEMBER_INVITATION_CONTAINER").pipe(
    Config.orElse(() =>
      Config.succeed(DEFAULT_COMPANY_MEMBER_INVITATION_CONTAINER)
    ),
    Effect.map((container) =>
      CompanyMemberInvitationRecords.layerStorage.pipe(
        Layer.provide(versionedKeyValueStoreLayer({ container }))
      )
    )
  )
);

const companyMemberRemovalRecordsLayer = Layer.unwrap(
  Config.String("COMPANY_MEMBER_REMOVAL_CONTAINER").pipe(
    Config.orElse(() => Config.succeed("customer-company-member-removals")),
    Effect.map((container) =>
      companyMemberRemovalRecordsLayerStorage.pipe(
        Layer.provide(versionedKeyValueStoreLayer({ container }))
      )
    )
  )
);

const customerAccountMembers = customerAccountMembersLayer.pipe(
  Layer.provide(
    Layer.mergeAll(
      Layer.orDie(authCompanyMemberInvitationsLayer),
      CompanyInvitationPolicy.layer.pipe(
        Layer.provide(storefrontPermissionAdapterLayer)
      ),
      Layer.orDie(companyMemberInvitationRecordsLayer),
      commerceAccounts,
      Layer.orDie(companyMemberIdentityProjectionLayer),
      Layer.orDie(identityUsersLayer)
    )
  )
);

export const appLayer = Layer.mergeAll(
  orderQueriesLayer.pipe(Layer.provide(commercetoolsClientsLayer), Layer.orDie),
  storefrontPermissionAdapterLayer,
  CommerceApp.layer,
  Layer.orDie(customerProfilesLayer),
  Layer.orDie(companyProfilesLayer),
  authSessionAdapterLayer,
  Layer.orDie(commerceCompanyMembershipsLayer),
  Layer.orDie(companyMemberRemovalRecordsLayer),
  customerAccountMembers,
  currentAuthLayer,
  nextRequestApiLayer,
  nextServerLayer,
  sentryEffectTelemetryLayer
);

export const AppRuntime = ManagedRuntime.make(appLayer);

export const orderPrograms = {
  company: { findOrderDetail: companyOrderDetail, listOrders: companyOrders },
  personal: {
    findOrderDetail: personalOrderDetail,
    listOrders: personalOrders,
  },
};
