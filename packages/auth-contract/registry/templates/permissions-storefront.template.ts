import { defineAuthorization } from "../permissions";
/*{% echo imports %}*/

export const authorization = defineAuthorization({/*{{ slots.permissions }}*/});
export const storefrontPermissions = authorization.permissions;
export type StorefrontPermission = (typeof storefrontPermissions)[number];
