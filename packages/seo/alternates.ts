import type { Locale } from "@repo/i18n";
import { getPathname } from "@repo/i18n/navigation";
import { routing } from "@repo/i18n/routing";
import type { Metadata } from "next";

import { siteUrl } from "./site-url";

export type PageLocation = {
  /** The page's path without its language prefix. */
  path: string;
  locale: Locale;
  /** An optional registered site origin for a multi-site CMS. */
  origin?: string;
};

/** The CMS supplies the path and the site supplies the locale and origin. */
export function pageUrl({ path, locale, origin }: PageLocation): string {
  const localized = getPathname({ href: path, locale });
  return origin ? new URL(localized, origin).href : siteUrl(localized);
}

/** A page's URL in each language it exists in, with the default one for other visitors. */
export function languageUrls(
  translations: readonly PageLocation[]
): Record<string, string> {
  const urls = Object.fromEntries(
    translations.map((page) => [page.locale, pageUrl(page)])
  );
  const defaultUrl = urls[routing.defaultLocale];
  return defaultUrl ? { ...urls, "x-default": defaultUrl } : urls;
}

/**
 * A page's canonical link, and links to its translations. A page shown in
 * another language than requested is canonical in the language it's written in.
 */
export function pageAlternates({
  contentLocale,
  requested,
  translations,
}: {
  contentLocale: string | undefined;
  requested: PageLocation;
  translations: readonly PageLocation[];
}): Metadata["alternates"] {
  const original = translations.find(({ locale }) => locale === contentLocale);
  return {
    canonical: pageUrl(original ?? requested),
    languages: languageUrls(translations),
  };
}
