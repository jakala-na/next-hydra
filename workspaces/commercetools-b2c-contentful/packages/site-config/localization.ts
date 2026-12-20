import type { LocalizationConfig } from "./schema";

export const localization = {
  defaultLocale: "en-US",
  locales: ["en-US"],
  storefronts: [
    {
      country: "US",
      currency: "USD",
      displayName: "United States (English)",
      isDefault: true,
      locale: "en-US",
      storeKey: "default-store",
    },
  ],
} as const satisfies LocalizationConfig;
