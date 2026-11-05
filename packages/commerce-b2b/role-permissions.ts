import type { VerifiedAccessToken } from "@repo/auth-contract/access-token";
import { PermissionAdapter } from "@repo/auth-contract/permissions";
import {
  accessTokenRoleAssignmentsLayer,
  RoleAssignmentsSource,
} from "@repo/auth-contract/role-assignments";
import { Effect, Layer } from "effect";

import { companyRolePolicies } from "./role-policy";

export const companyPermissionAdapterLayer = Layer.effect(
  PermissionAdapter,
  Effect.gen(function* () {
    const source = yield* RoleAssignmentsSource;
    return PermissionAdapter.of({
      has: (context, permission) =>
        context.scope.type === "business-unit"
          ? source
              .get(context)
              .pipe(
                Effect.map((roles) =>
                  roles.some((role) =>
                    companyRolePolicies.some(
                      (policy) =>
                        Object.hasOwn(policy, role) &&
                        policy[role]?.includes(permission)
                    )
                  )
                )
              )
          : Effect.succeed(false),
    });
  })
);

export const companyTokenPermissionAdapterLayer = (
  token: VerifiedAccessToken | undefined
) =>
  companyPermissionAdapterLayer.pipe(
    Layer.provide(accessTokenRoleAssignmentsLayer(token))
  );
