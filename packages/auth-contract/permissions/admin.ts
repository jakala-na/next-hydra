import { defineAuthorization } from "../permissions";

// Recipes compose this module separately from the storefront's vocabulary.
export const authorization = defineAuthorization();
export const adminPermissions = authorization.permissions;
export type AdminPermission = (typeof adminPermissions)[number];
