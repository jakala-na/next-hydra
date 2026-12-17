import "server-only";
import type { CompanyMemberProvisioning } from "@repo/commerce-core/services/company-member-provisioning";
import { Effect, Layer, ManagedRuntime } from "effect";

import type { Invitations } from "./services/company-invitations";
import type { CompanyMemberIdentityProjection } from "./services/company-member-identity-projection";

/** The recipe aliases this module to a host-composed, server-only runtime. */
export const companyMemberInvitationRuntime = ManagedRuntime.make(
  Layer.effectContext<
    CompanyMemberProvisioning | CompanyMemberIdentityProjection | Invitations,
    never,
    never
  >(Effect.die("Company invitation runtime is not configured"))
);
