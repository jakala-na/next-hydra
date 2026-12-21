import { REGISTRATION_READ_PERMISSION } from "../permissions";

export const registrationAdminScreens = [
  {
    description: "Review company registrations and record approval decisions.",
    href: "/registration-approvals",
    permissions: [REGISTRATION_READ_PERMISSION],
    title: "Registration approvals",
  },
] as const;
