import { identityUsersLayer } from "@repo/auth/identity-users";
/*{% echo imports %}*/
import "server-only";
import {
  companyMemberInvitationsLayer,
  companyMemberIdentityProjectionLayer,
} from "@repo/auth/invitations";
import { storefrontRoleAssignmentsLayer } from "@repo/auth/permissions-server";
import { authSessionAdapterLayer } from "@repo/auth/server";
import { companyBuyingContextLayer } from "@repo/commerce-b2b/commerce-context";
import {
  findOrderDetail as companyOrderDetail,
  listOrders as companyOrders,
} from "@repo/commerce-b2b/orders/programs";
import { companyPermissionAdapterLayer } from "@repo/commerce-b2b/role-permissions";
import { makeCommerceBaseApp } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { CartPolicies } from "@repo/commerce-core/services/cart-policies";
import { additionalCommerceServicesLayer } from "@repo/commerce-provider/additional-services";
import { companyBuyerAccountsLayer } from "@repo/commerce-provider/company/accounts";
import { ShopifyCompanyAdmin } from "@repo/commerce-provider/company/admin";
import { withCompanySession } from "@repo/commerce-provider/company/commerce-context";
import { companyMembershipsLayer } from "@repo/commerce-provider/company/memberships";
import { companyProductDiscoveryLayer } from "@repo/commerce-provider/company/product";
import { companyProfilesLayer } from "@repo/commerce-provider/company/profiles";
import { companyMemberProvisioningLayer } from "@repo/commerce-provider/company/provisioning";
import { companyStorageLayer } from "@repo/commerce-provider/company/storage";
import { ShopifyCustomerAccounts } from "@repo/commerce-provider/customer-account/accounts";
import { authenticatedCurrentCartLayer } from "@repo/commerce-provider/customer-account/cart";
import { orderQueriesLayer } from "@repo/commerce-provider/orders/queries";
import { ShopifyStorefrontClient } from "@repo/commerce-provider/provider";
import { companyInvitationsLayer } from "@repo/commerce-provider/registration";
import { makeCompanyMemberInvitationLayer } from "@repo/company-registration/member-invitation-app";
import { sentryEffectTelemetryLayer } from "@repo/observability/effect";
import { Layer, ManagedRuntime } from "effect";

import { currentAuthLayer } from "./current-auth";
import { nextRequestApiLayer } from "./next-request";
import { nextServerLayer } from "./next-server";

export const purchasingMode = "b2b" as const;

const storefrontPermissionAdapterLayer = companyPermissionAdapterLayer.pipe(
  Layer.provide(storefrontRoleAssignmentsLayer)
);

const companyInvitations = makeCompanyMemberInvitationLayer({
  invitations: companyInvitationsLayer,
  services: Layer.mergeAll(
    storefrontPermissionAdapterLayer,
    companyMemberInvitationsLayer,
    companyMemberIdentityProjectionLayer,
    identityUsersLayer,
    companyMemberProvisioningLayer.pipe(
      Layer.provide(
        companyStorageLayer("identities").pipe(
          Layer.provide(ShopifyCompanyAdmin.layer)
        )
      ),
      Layer.provide(ShopifyCompanyAdmin.layer)
    )
  ),
}).pipe(Layer.orDie);

export const CommerceApp = makeCommerceBaseApp({
  commerceContextLayer: (request) =>
    withCompanySession(request, companyBuyingContextLayer(request)),
  currentCartLayer: () => authenticatedCurrentCartLayer,
  layer: Layer.mergeAll(
    CartPolicies.layer,
    ShopifyStorefrontClient.layer,
    companyBuyerAccountsLayer.pipe(
      Layer.provideMerge(ShopifyCustomerAccounts.layer),
      Layer.provideMerge(
        Layer.mergeAll(authSessionAdapterLayer, nextRequestApiLayer)
      )
    )
  ),
  productDiscoveryLayer: companyProductDiscoveryLayer,
});
export const appLayer = Layer.mergeAll(
  Layer.orDie(additionalCommerceServicesLayer),
  orderQueriesLayer,
  storefrontPermissionAdapterLayer,
  CommerceApp.layer,
  companyInvitations,
  companyMembershipsLayer,
  companyProfilesLayer,
  authSessionAdapterLayer,
  currentAuthLayer,
  nextServerLayer,
  sentryEffectTelemetryLayer
) /*{% if enabled.services %}*/
  .pipe({/*{{ slots.services }}*/}); /*{% endif %}*/
export const AppRuntime = ManagedRuntime.make(appLayer);

export const companyMemberInvitationRuntime = AppRuntime;

export const orderPrograms = {
  company: { findOrderDetail: companyOrderDetail, listOrders: companyOrders },
};
