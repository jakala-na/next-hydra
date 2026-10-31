import { defineAuthorization } from "@repo/auth-contract/permissions";

export const REGISTRATION_READ_PERMISSION = "registration.read";
export const REGISTRATION_DECIDE_PERMISSION = "registration.decide";

/** Merchant review permissions belong to Admin, not the applicant's storefront. */
export const registrationPermissions = [
  REGISTRATION_READ_PERMISSION,
  REGISTRATION_DECIDE_PERMISSION,
] as const;

export type RegistrationPermission = (typeof registrationPermissions)[number];
export const registrationAuthorization = defineAuthorization(
  registrationPermissions
);
