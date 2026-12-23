import { localization } from "@repo/site-config";
import { Schema } from "effect";

// next-intl recognizes a locale prefix even when its casing differs.
const prefixes = new Set(
  localization.locales.map((locale) => locale.toLowerCase())
);

export function isLocalePrefix(segment: string): boolean {
  return prefixes.has(segment.toLowerCase());
}

/** A decoded, site-relative path. The web router owns the locale prefix. */
export const CmsPagePath = Schema.String.check(
  Schema.isPattern(/^\/(?:[^/?#%\\\p{Cc}]+(?:\/[^/?#%\\\p{Cc}]+)*)?$/u, {
    message: "Invalid page path. Use / or a decoded path such as /guides/été.",
  }),
  Schema.makeFilter((path) => {
    const segments = path.slice(1).split("/");
    const first = segments[0] ?? "";
    return (
      (path.trimEnd() === path &&
        first !== "api" &&
        !isLocalePrefix(first) &&
        !segments.some((part) => part === "." || part === "..")) ||
      "Invalid page path. Omit locale prefixes, reserved routes and dot segments."
    );
  })
);

export const isCmsPagePath = Schema.is(CmsPagePath);
