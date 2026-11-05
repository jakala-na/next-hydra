import type { IdentityRoleAssignments } from "@repo/auth-contract/role-assignments";
import type { CompanyMemberIdentityProjection } from "@repo/company-registration/services/company-member-identity-projection";
import type { Layer } from "effect";

/** Shopify composes provider-neutral SQL persistence for registrations and invitations. */
export {
  registrationPersistenceLayer,
  companyInvitationsLayer,
} from "@repo/company-registration/postgres";

export const withCompanyMemberIdentityProjection = <E, R, E2, R2>(
  auth: Layer.Layer<CompanyMemberIdentityProjection, E, R>,
  _roles: Layer.Layer<IdentityRoleAssignments, E2, R2>
) => auth;
