export const REGISTRATION_READ_PERMISSION = "registration.read";
export const REGISTRATION_DECIDE_PERMISSION = "registration.decide";

export const registrationPermissions = [
  REGISTRATION_READ_PERMISSION,
  REGISTRATION_DECIDE_PERMISSION,
] as const;
export type RegistrationPermission = (typeof registrationPermissions)[number];
