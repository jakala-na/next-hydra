import {
  REGISTRATION_READ_PERMISSION,
  REGISTRATION_DECIDE_PERMISSION,
} from "@repo/company-registration/permission-definitions";
import type { RegistrationPermission } from "@repo/company-registration/permission-definitions";

import { applicationPermissionKeys, permissionChecker } from "./permissions";

export const registrationPermissionChecker = (
  entryPoint: string,
  grants: readonly { readonly name: string; readonly value: boolean }[]
) => {
  const native = permissionChecker(grants);
  const administrator = applicationPermissionKeys(entryPoint);
  const keys = applicationPermissionKeys(entryPoint, "registrations");
  return {
    has: (permission: RegistrationPermission) =>
      (permission === REGISTRATION_READ_PERMISSION ||
        permission === REGISTRATION_DECIDE_PERMISSION) &&
      (native.has(administrator.Manage) ||
        (permission === REGISTRATION_READ_PERMISSION
          ? native.has(keys.View)
          : native.has(keys.Manage))),
  };
};
