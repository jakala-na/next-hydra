import type { PermissionAdapter } from "@repo/auth-contract/permissions";
import { unconfiguredNextCommerceBinding } from "@repo/commerce-core/runtime/bindings";
import type { CommerceBaseRequestServices } from "@repo/commerce-core/runtime/make-commerce-base-app";
import type { CommerceBuyerAccounts } from "@repo/commerce-core/services/commerce-buyer-accounts";
import type { CommerceCompanyMemberships } from "@repo/commerce-core/services/commerce-company-memberships";

import type { CompanyMemberRemovalRecords } from "./services/company-member-removal-records";
import type { CustomerAccountMembers } from "./services/customer-account-members";

/** The invitation recipe supplies its application runtime without company-administration requirements. */
export const { CommerceActions, NextCommerce } =
  unconfiguredNextCommerceBinding<
    CommerceBaseRequestServices,
    | CommerceBuyerAccounts
    | CustomerAccountMembers
    | CommerceCompanyMemberships
    | CompanyMemberRemovalRecords
    | PermissionAdapter
  >();
