import "server-only";
import type { CompanyMemberProvisioning } from "@repo/commerce-core/services/company-member-provisioning";
import { Effect, Layer, ManagedRuntime } from "effect";

import type { CompanyMemberIdentityProjection } from "./services/company-member-identity-projection";
import type { CompanyMemberInvitationRecords } from "./services/company-member-invitation-records";

/** The recipe aliases this module to a host-composed, server-only runtime. */
export const companyMemberInvitationRuntime = ManagedRuntime.make(
  Layer.effectContext<
    | CompanyMemberProvisioning
    | CompanyMemberIdentityProjection
    | CompanyMemberInvitationRecords,
    never,
    never
  >(Effect.die("Company invitation runtime is not configured"))
);
