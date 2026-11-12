export const localizationPath = "packages/site-config/localization.ts";

export function initialLocalization(hasCommerce: boolean): string {
  const configuration = {
    defaultLocale: "en-US",
    locales: hasCommerce ? ["en-US", "en-CA", "fr-CA"] : ["en-US"],
    storefronts: hasCommerce
      ? [
          {
            storeKey: "default-store",
            locale: "en-US",
            country: "US",
            currency: "USD",
            isDefault: true,
            displayName: "United States (English)",
          },
          {
            storeKey: "canada",
            locale: "en-CA",
            country: "CA",
            currency: "CAD",
            isDefault: true,
            displayName: "Canada (English)",
          },
          {
            storeKey: "canada",
            locale: "fr-CA",
            country: "CA",
            currency: "CAD",
            isDefault: true,
            displayName: "Canada (français)",
          },
        ]
      : [],
  };
  return `import type { LocalizationConfig } from "./schema";

export const localization = ${JSON.stringify(configuration, null, 2)} as const satisfies LocalizationConfig;
`;
}
