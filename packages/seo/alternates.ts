import type { Locale } from "@repo/i18n";
import { getPathname } from "@repo/i18n/navigation";
import { routing } from "@repo/i18n/routing";
import type { Metadata } from "next";

import { siteUrl } from "./site-url";

export type PageLocation = {
  /** The page's path without its language prefix. */
  path: string;
  locale: Locale;
};

/** A page's public URL. The homepage has a path of its own in the CMS, but visitors see `/`. */
export function pageUrl(
  { path, locale }: PageLocation,
  homepagePath = "/"
): string {
  const href = path === homepagePath ? "/" : path;
  return siteUrl(getPathname({ href, locale }));
}

/** A page's URL in each language it exists in, with the default one for other visitors. */
export function languageUrls(
  translations: readonly PageLocation[],
  homepagePath?: string
): Record<string, string> {
  const urls = Object.fromEntries(
    translations.map((page) => [page.locale, pageUrl(page, homepagePath)])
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
  homepagePath,
  requested,
  translations,
}: {
  contentLocale: string | undefined;
  homepagePath: string;
  requested: PageLocation;
  translations: readonly PageLocation[];
}): Metadata["alternates"] {
  const original = translations.find(({ locale }) => locale === contentLocale);
  return {
    canonical: pageUrl(original ?? requested, homepagePath),
    languages: languageUrls(translations, homepagePath),
  };
}
