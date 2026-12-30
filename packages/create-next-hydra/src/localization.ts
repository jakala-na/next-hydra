export const localizationPath = "packages/site-config/localization.ts";

export function starterLocalization(
  hasCommerce: boolean,
  tenants: readonly string[]
) {
  return {
    defaultLocale: "en-US",
    locales: hasCommerce ? ["en-US", "en-CA", "fr-CA"] : ["en-US"],
    storefronts: hasCommerce
      ? [
          {
            ...(tenants.length ? { tenants } : {}),
            country: "US",
            currency: "USD",
            displayName: "United States (English)",
            isDefault: true,
            locale: "en-US",
            storeKey: "default-store",
          },
          {
            ...(tenants.length ? { tenants } : {}),
            country: "CA",
            currency: "CAD",
            displayName: "Canada (English)",
            isDefault: true,
            locale: "en-CA",
            storeKey: "canada",
          },
          {
            ...(tenants.length ? { tenants } : {}),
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
}

export function initialLocalization(
  hasCommerce: boolean,
  tenants: readonly string[]
): string {
  const configuration = starterLocalization(hasCommerce, tenants);
  return `import type { LocalizationConfig } from "./schema";

export const localization = ${JSON.stringify(configuration, null, 2)} as const satisfies LocalizationConfig;
`;
}
