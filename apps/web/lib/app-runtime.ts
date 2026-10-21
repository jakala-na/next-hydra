import { identityUsersLayer } from "@repo/auth/identity-users";
import {
  companyMemberIdentityProjectionLayer,
  companyMemberInvitationsLayer as authCompanyMemberInvitationsLayer,
} from "@repo/auth/invitations";
import { authSessionAdapterLayer } from "@repo/auth/server";
import "server-only";
import { companyCommerceContextLayer } from "@repo/commerce-b2b/commerce-context";
import { makePurchasingCommerceContextLayer } from "@repo/commerce-b2c/commerce-context/purchasing-context";
import { CheckoutPolicies } from "@repo/commerce-checkout/checkout-policy";
import { makeCheckoutApp } from "@repo/commerce-checkout/runtime";
import { makeCommerceBaseApp } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { CartPolicies } from "@repo/commerce-core/services/cart-policies";
import {
  addressBookLayer,
  cartsLayer,
  commercetoolsClientsLayer,
  commerceAccountsLayer,
  customerProfilesLayer,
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

const commerce = makeCommerceBaseApp({
  cartPoliciesLayer: CartPolicies.layer,
  cartsLayer: Layer.orDie(
    cartsLayer.pipe(Layer.provide(commercetoolsClientsLayer))
  ),
  commerceAccountsLayer: commerceAccounts,
  commerceContextLayer: purchasingCommerceContextLayer,
  productDiscoveryLayer: Layer.orDie(productDiscoveryLayer),
});

export const CommerceApp = makeCheckoutApp({
  addressBookLayer: Layer.orDie(addressBookLayer),
  checkoutPaymentsLayer,
  checkoutPoliciesLayer: CheckoutPolicies.layer,
  commerce,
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
      CompanyInvitationPolicy.layer,
      Layer.orDie(companyMemberInvitationRecordsLayer),
      commerceAccounts,
      Layer.orDie(companyMemberIdentityProjectionLayer),
      Layer.orDie(identityUsersLayer)
    )
  )
);

export const appLayer = Layer.mergeAll(
  CommerceApp.layer,
  Layer.orDie(customerProfilesLayer),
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
