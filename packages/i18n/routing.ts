import { defineRouting } from "next-intl/routing";

import { defaultLocale, locales } from "./config";

export const routing = defineRouting({
  // These headers claim every page exists in every language. Pages and the
  // sitemap link to the translations they really have.
  alternateLinks: false,
  // A list of all locales that are supported
  locales,
  localePrefix: "as-needed",
  // Used when no locale matches
  defaultLocale,
});
