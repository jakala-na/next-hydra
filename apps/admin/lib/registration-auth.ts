import "server-only";
import { hasRegistrationPermission } from "@repo/company-registration/admin/permissions";
import type { RegistrationPermission } from "@repo/company-registration/permissions";
import { forbidden } from "next/navigation";

import { requireAdminSession } from "./admin-auth";

export { hasRegistrationPermission } from "@repo/company-registration/admin/permissions";
export {
  REGISTRATION_DECIDE_PERMISSION as ADMIN_REGISTRATION_DECIDE_PERMISSION,
  REGISTRATION_READ_PERMISSION as ADMIN_REGISTRATION_READ_PERMISSION,
} from "@repo/company-registration/permissions";

export async function requireRegistrationPermission(
  permission: RegistrationPermission
) {
  const session = await requireAdminSession();

  if (!(await hasRegistrationPermission(session, permission))) {
    forbidden();
  }

  return session;
}
