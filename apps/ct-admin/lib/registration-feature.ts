import { CheckBoldIcon } from "@commercetools-uikit/icons";

export const registrationFeature = {
  additionalOAuthScopes: [
    {
      manage: ["manage_customers"],
      name: "registrations",
      view: ["view_customers"],
    },
  ],
  navigation: [
    {
      icon: CheckBoldIcon,
      label: "Registration approvals",
      screen: "approvals",
    },
  ],
} as const;
