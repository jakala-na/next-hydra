import type { CompanyRolePolicy } from "./role-definitions";
import { companyRolePermissions } from "./role-definitions";
import { shoppingListRolePermissions } from "./shopping-lists/permissions";

/** Recipes select the installed feature policies. */
export const companyRolePolicies: readonly CompanyRolePolicy[] = [
  companyRolePermissions,
  shoppingListRolePermissions,
];
