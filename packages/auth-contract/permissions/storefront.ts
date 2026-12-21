import { defineAuthorization } from "../permissions";

// Recipes compose this module from installed storefront features.
export const authorization = defineAuthorization();
export const storefrontPermissions = authorization.permissions;
export type StorefrontPermission = (typeof storefrontPermissions)[number];
