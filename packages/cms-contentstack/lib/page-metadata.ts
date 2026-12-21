import type { Locale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import type { Metadata } from "next";

import { getLandingPage } from "./landing-page";
import { transformLocale } from "./utils/transform-locale";

export async function getPageMetadata(url: string, locale: Locale) {
  const { pageData } = await getLandingPage(url, locale);
  if (!pageData) {
    return;
  }
  const actualLocale =
    routing.locales.find(
      (candidate) => transformLocale(candidate) === pageData.system?.locale
    ) ?? locale;
  const metadata: Metadata = {
    title: pageData.title ?? pageData.display_title,
  };
  return { metadata, locale: actualLocale, translations: {} };
}
