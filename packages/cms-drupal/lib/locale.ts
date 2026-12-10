import { routing } from "@repo/i18n/routing";

import { drupalLangcode } from "./locale-map";

const LEADING_SLASHES = /^\/+/u;

export const drupalLangcodeByLocale = Object.fromEntries(
  routing.locales.map((locale) => [locale, drupalLangcode(locale)])
);

export type DrupalLangcode = string;

export function isDrupalLangcode(
  value: string | null | undefined
): value is DrupalLangcode {
  return (
    value !== null &&
    value !== undefined &&
    Object.values(drupalLangcodeByLocale).includes(value)
  );
}

export const toDrupalLangcode = (locale: string): DrupalLangcode =>
  drupalLangcode(locale);

/** The site's locale for a Drupal language, if the site has it. */
export function fromDrupalLangcode(langcode: string | undefined) {
  return routing.locales.find(
    (locale) => drupalLangcodeByLocale[locale] === langcode
  );
}

export function toDrupalPath(path: string, locale: string): string {
  const normalizedPath =
    path === "/" ? path : `/${path.replace(LEADING_SLASHES, "")}`;
  if (locale === routing.defaultLocale) {
    return normalizedPath;
  }

  return normalizedPath === "/" ? `/${locale}` : `/${locale}${normalizedPath}`;
}

/** Map verified Canvas preview language to the application's locale URL. */
export function toCanvasPreviewPath(path: string, language?: string): string {
  const locale = fromDrupalLangcode(language);
  if (!locale) {
    return path;
  }
  const url = new URL(path, "https://preview.invalid");
  const segments = url.pathname.split("/");
  if (
    segments[1] &&
    routing.locales.some((candidate) => candidate === segments[1])
  ) {
    segments.splice(1, 1);
  }
  return `${toDrupalPath(segments.join("/") || "/", locale)}${url.search}${url.hash}`;
}
