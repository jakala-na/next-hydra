import { unconfiguredNextCommerceBinding } from "@repo/commerce-core/runtime/bindings";
import type {
  CommerceBaseRequestServices,
  CommerceBaseStableServices,
} from "@repo/commerce-core/runtime/make-commerce-base-app";
import type { CommerceCompanyMemberships } from "@repo/commerce-core/services/commerce-company-memberships";

import type { CompanyMemberRemovalRecords } from "./services/company-member-removal-records";
import type { CustomerAccountMembers } from "./services/customer-account-members";

export type { CommerceActionClient } from "@repo/commerce-core/runtime/bindings";

/** The company purchasing recipe binds this module to the application's runtime. */
export const { CommerceActions, NextCommerce } =
  unconfiguredNextCommerceBinding<
    CommerceBaseRequestServices,
    | CommerceBaseStableServices
    | CommerceCompanyMemberships
    | CompanyMemberRemovalRecords
    | CustomerAccountMembers
  >();
