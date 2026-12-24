import { defineAuthorization } from "@repo/auth-contract/permissions";

import { registrationPermissions } from "./permission-definitions";

export {
  REGISTRATION_READ_PERMISSION,
  REGISTRATION_DECIDE_PERMISSION,
  registrationPermissions,
} from "./permission-definitions";
export type { RegistrationPermission } from "./permission-definitions";
export const registrationAuthorization = defineAuthorization(
  registrationPermissions
);
