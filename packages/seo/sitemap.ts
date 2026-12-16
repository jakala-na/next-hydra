import type { MetadataRoute } from "next";

import { languageUrls, pageUrl } from "./alternates";
import type { PageLocation } from "./alternates";

export type SitemapPage = PageLocation & {
  /** The same for each translation of a page. */
  id: string;
  lastModified?: string;
};

/** The sitemap of every page the installed packages list, with links between translations. */
export function buildSitemap(
  pages: readonly SitemapPage[],
  homepagePath: string
): MetadataRoute.Sitemap {
  const translations = new Map<string, SitemapPage[]>();
  for (const page of pages) {
    translations.set(page.id, [...(translations.get(page.id) ?? []), page]);
  }
  const entries = pages.map((page) => ({
    alternates: {
      languages: languageUrls(translations.get(page.id) ?? [], homepagePath),
    },
    lastModified: page.lastModified,
    url: pageUrl(page, homepagePath),
  }));
  // oxlint-disable-next-line unicorn/no-array-sort -- The array is new here, and packages target ES2022, which has no toSorted.
  return entries.sort((first, second) => first.url.localeCompare(second.url));
}
