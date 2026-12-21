export const localizationPath = "packages/site-config/localization.ts";

export function initialLocalization(hasCommerce: boolean): string {
  const configuration = {
    defaultLocale: "en-US",
    locales: hasCommerce ? ["en-US", "en-CA", "fr-CA"] : ["en-US"],
    storefronts: hasCommerce
      ? [
          {
            country: "US",
            currency: "USD",
            displayName: "United States (English)",
            isDefault: true,
            locale: "en-US",
            storeKey: "default-store",
          },
          {
            country: "CA",
            currency: "CAD",
            displayName: "Canada (English)",
            isDefault: true,
            locale: "en-CA",
            storeKey: "canada",
          },
          {
            country: "CA",
            currency: "CAD",
            displayName: "Canada (français)",
            isDefault: true,
            locale: "fr-CA",
            storeKey: "canada",
          },
        ]
      : [],
  };
  return `import type { LocalizationConfig } from "./schema";

export const localization = ${JSON.stringify(configuration, null, 2)} as const satisfies LocalizationConfig;
`;
}
