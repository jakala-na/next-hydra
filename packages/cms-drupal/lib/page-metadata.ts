import { isPageRedirect, toNextMetadata } from "@drupal-canvas/headless-next";
import type { DrupalRoute } from "@drupal-canvas/headless-next";
import type { Locale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";

import { getCanvasPage } from "./canvas-page";
import { toContentPath } from "./content-path";
import { toDrupalLangcode, toDrupalPath } from "./locale";

function fromLangcode(langcode: string) {
  return routing.locales.find(
    (candidate) => toDrupalLangcode(candidate) === langcode
  );
}

export function translationPaths(entries: DrupalRoute["translations"]) {
  const paths: Partial<Record<Locale, string>> = {};
  for (const entry of entries) {
    const locale = fromLangcode(entry.langcode);
    if (
      locale &&
      entry.translationAvailable &&
      !entry.external &&
      /^\/(?![\/\\])/u.test(entry.url)
    ) {
      paths[locale] = toContentPath(entry.url);
    }
  }
  return paths;
}

export async function getPageMetadata(url: string, locale: Locale) {
  const page = await getCanvasPage(toDrupalPath(url, locale));
  if (!page || isPageRedirect(page) || !page.route.entity) {
    return;
  }
  const metadata = toNextMetadata(page.head);
  // Drupal's head can contain backend URLs. The web application owns public URLs.
  if (metadata.openGraph) {
    delete metadata.openGraph.url;
  }
  return {
    metadata,
    locale: fromLangcode(page.route.entity.langcode) ?? locale,
    translations: translationPaths(page.route.translations),
  };
}
