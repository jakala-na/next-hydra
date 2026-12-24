import { AuthUserId } from "@repo/auth-contract/access-token";
import { organizationPermissionsLayer } from "@repo/auth-contract/permissions";
import type { AuthSession } from "@repo/auth-contract/session";
import { Effect } from "effect";

import { registrationAuthorization } from "../permissions";
import type { RegistrationPermission } from "../permissions";

export const hasRegistrationPermission = async (
  session: AuthSession,
  permission: RegistrationPermission
) =>
  await Effect.runPromise(
    registrationAuthorization.has(permission).pipe(
      Effect.provide(
        organizationPermissionsLayer({
          authUserId:
            session.user === null
              ? undefined
              : AuthUserId.make(session.user.id),
          organizationId: session.organizationId,
          permissions: session.permissions,
        })
      )
    )
  );
