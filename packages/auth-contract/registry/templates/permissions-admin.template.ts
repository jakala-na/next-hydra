import { defineAuthorization } from "../permissions";
/*{% echo imports %}*/

export const authorization = defineAuthorization({/*{{ slots.permissions }}*/});
export const adminPermissions = authorization.permissions;
export type AdminPermission = (typeof adminPermissions)[number];
