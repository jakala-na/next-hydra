import type { LocalizationConfig } from "./schema";

export const localization = {
  defaultLocale: "en-US",
  locales: ["en-US", "fr-FR"],
  storefronts: [
    {
      tenants: ["atlas", "boreal"],
      country: "US",
      currency: "USD",
      displayName: "United States (English)",
      isDefault: true,
      locale: "en-US",
      storeKey: "default-store",
    },
    {
      tenants: ["atlas"],
      country: "FR",
      currency: "EUR",
      displayName: "France (français)",
      isDefault: true,
      locale: "fr-FR",
      storeKey: "default-store",
    },
    {
      tenants: ["boreal"],
      country: "FR",
      currency: "EUR",
      displayName: "France (français)",
      isDefault: false,
      locale: "fr-FR",
      storeKey: "de-fr-uk",
    },
  ],
} as const satisfies LocalizationConfig;
