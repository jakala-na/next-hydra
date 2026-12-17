import { IdentityMembershipProjectionFailure } from "@repo/auth-contract/identity-memberships";
import type { IdentityRoleAssignments } from "@repo/auth-contract/role-assignments";
import { CompanyMemberIdentityProjection } from "@repo/company-registration/services/company-member-identity-projection";
import { Effect, Layer } from "effect";

import { commercetoolsRestClientLayer } from "../client/layers";
import { CompanyIdentitySync, companyIdentitySyncLayer } from "./identity-sync";
import { companyIdentitySyncSourceLayer } from "./identity-sync-source";

const reconciledProjectionLayer = Layer.effect(
  CompanyMemberIdentityProjection,
  Effect.gen(function* () {
    const auth = yield* CompanyMemberIdentityProjection;
    const sync = yield* CompanyIdentitySync;
    const reconcile = (authUserId: string, operation: "project" | "remove") =>
      sync.syncUser(authUserId).pipe(
        Effect.mapError(
          (cause) =>
            new IdentityMembershipProjectionFailure({
              cause,
              message: "Could not synchronize company membership.",
              operation,
              reason: "unavailable",
            })
        )
      );
    return CompanyMemberIdentityProjection.of({
      projectAcceptedInvitation: auth.projectAcceptedInvitation,
      projectMembership: ({ authUserId }) => reconcile(authUserId, "project"),
      removeMembership: ({ authUserId }) => reconcile(authUserId, "remove"),
    });
  })
);

export const withCompanyMemberIdentityProjection = <E, R, E2, R2>(
  auth: Layer.Layer<CompanyMemberIdentityProjection, E, R>,
  roles: Layer.Layer<IdentityRoleAssignments, E2, R2>
) =>
  reconciledProjectionLayer.pipe(
    Layer.provide(
      Layer.merge(
        auth,
        companyIdentitySyncLayer.pipe(
          Layer.provide(
            Layer.merge(
              roles,
              companyIdentitySyncSourceLayer.pipe(
                Layer.provide(commercetoolsRestClientLayer)
              )
            )
          )
        )
      )
    )
  );
