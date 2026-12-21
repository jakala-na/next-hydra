import { UsersIcon } from "@commercetools-uikit/icons";

export const impersonationFeature = {
  additionalOAuthScopes: [
    {
      manage: ["manage_customers"],
      name: "impersonation",
      view: ["view_customers"],
    },
  ],
  navigation: [
    {
      icon: UsersIcon,
      label: "Customer impersonation",
      screen: "impersonation",
    },
  ],
} as const;
