import "server-only";
import { AuthUserId } from "@repo/auth-contract/access-token";
import { organizationPermissionsLayer } from "@repo/auth-contract/permissions";
import type { AuthSession } from "@repo/auth-contract/session";
import { withAuth } from "@repo/auth/server";
import { registrationAuthorization } from "@repo/company-registration/permissions";
import type { RegistrationPermission } from "@repo/company-registration/permissions";
import { Effect } from "effect";
import { forbidden, redirect } from "next/navigation";

export {
  REGISTRATION_DECIDE_PERMISSION as ADMIN_REGISTRATION_DECIDE_PERMISSION,
  REGISTRATION_READ_PERMISSION as ADMIN_REGISTRATION_READ_PERMISSION,
} from "@repo/company-registration/http/registration-api";

export const hasAdminPermission = async (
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

export async function requireAdminPermission(
  permission: RegistrationPermission
) {
  const session = await withAuth();

  if (!session.user) {
    redirect("/sign-in");
  }

  if (!(await hasAdminPermission(session, permission))) {
    forbidden();
  }

  return session;
}
