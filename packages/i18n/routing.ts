import { defineRouting } from "next-intl/routing";

import { defaultLocale, locales } from "./config";

export const routing = defineRouting({
  // These headers claim every page exists in every language. Pages and the
  // sitemap link to the translations they really have.
  alternateLinks: false,
  // Used when no locale matches
  defaultLocale,
  localePrefix: "as-needed",
  // A list of all locales that are supported
  locales,
});

/** next-intl resolves domains and public prefixes to the full [locale] segment.
 * Cache invalidation targets these internal destinations, even for the default locale. */
export function internalPaths(path: string) {
  const suffix = path === "/" ? "" : path;
  return routing.locales.map((locale) => `/${locale}${suffix}`);
}
