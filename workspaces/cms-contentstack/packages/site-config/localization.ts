import type { LocalizationConfig } from "./schema";

export const localization = {
  defaultLocale: "en-US",
  locales: ["en-US"],
  storefronts: [],
} as const satisfies LocalizationConfig;
