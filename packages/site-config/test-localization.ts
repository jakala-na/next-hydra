import type { LocalizationConfig } from "./schema";

const locales = [
  "en-US",
  "en-GB",
  "es-ES",
  "fr-FR",
  "de-DE",
  "it-IT",
  "pt-PT",
  "nl-NL",
] as const;

const currencies = new Map<string, string>([
  ["en-US", "USD"],
  ["en-GB", "GBP"],
]);

/** Store and language settings for commerce scenarios with US and European markets. */
export const localization = {
  defaultLocale: "en-US",
  locales,
  storefronts: locales.map((locale) => ({
    country: locale.slice(-2),
    currency: currencies.get(locale) ?? "EUR",
    isDefault: true,
    tenants: ["test-brand"],
    orderLinkOrigin: `https://${locale.toLowerCase()}.example.test`,
    locale,
    storeKey: ["en-GB", "fr-FR", "de-DE"].includes(locale)
      ? "de-fr-uk"
      : "default-store",
  })),
} satisfies LocalizationConfig;
