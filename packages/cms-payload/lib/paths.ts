import { isCmsPagePath, isLocalePrefix } from "@repo/cms-core/routing";
import { defaultLocale, locales } from "@repo/i18n/config";

/** Payload stores bare slugs; app and search contracts use site-relative paths. */
export function pagePath(slug: string): string {
  if (!/^[a-z0-9]+(?:[-/][a-z0-9]+)*$/u.test(slug)) {
    throw new Error("Content slug must be a relative lowercase path");
  }
  const path = slug === "home" ? "/" : `/${slug}`;
  if (!isCmsPagePath(path) || slug.split("/")[0] === "cms") {
    throw new Error("Content slug conflicts with an application route");
  }
  return path;
}

/** Authored site links follow the same locale contract as page destinations. */
export function localizeLink(href: string, locale: string): string {
  if (!locales.some((candidate) => candidate === locale)) {
    throw new Error("Unsupported content locale");
  }
  const first = href.split(/[/?#]/u)[1] ?? "";
  if (
    !href.startsWith("/") ||
    href.startsWith("//") ||
    isLocalePrefix(first) ||
    ["api", "cms", "_next"].includes(first)
  ) {
    return href;
  }
  return locale === defaultLocale
    ? href
    : `/${locale}${href === "/" ? "" : href}`;
}

export function contentPath(slug: string, locale: string): string {
  return localizeLink(pagePath(slug), locale);
}

export function scopedLink(
  href: string,
  scope: { pathPrefix: string }
): string {
  if (!scope.pathPrefix || !href.startsWith("/") || href.startsWith("//")) {
    return href;
  }
  const locale = locales.find(
    (value) => href === `/${value}` || href.startsWith(`/${value}/`)
  );
  return locale
    ? `/${locale}${scope.pathPrefix}${href.slice(locale.length + 1)}`
    : `${scope.pathPrefix}${href}`;
}

// Shared with CMS Core so operators can explicitly expire all published reads.
export const contentTag = "cms";
