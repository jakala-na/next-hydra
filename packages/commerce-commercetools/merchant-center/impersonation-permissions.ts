import type { impersonationPermissions } from "@repo/auth-contract/impersonation";

import { applicationPermissionKeys, permissionChecker } from "./permissions";

export const impersonationPermissionChecker = (
  entryPoint: string,
  grants: readonly { readonly name: string; readonly value: boolean }[]
) => {
  const native = permissionChecker(grants);
  const administrator = applicationPermissionKeys(entryPoint);
  const keys = applicationPermissionKeys(entryPoint, "impersonation");
  return {
    has: (permission: (typeof impersonationPermissions)[number]) =>
      (permission === "impersonation.read" ||
        permission === "impersonation.start") &&
      (native.has(administrator.Manage) ||
        (permission === "impersonation.read"
          ? native.has(keys.View)
          : native.has(keys.Manage))),
  };
};
