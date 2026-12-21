import { routing } from "@repo/i18n/routing";
import type { SitemapPage } from "@repo/seo/sitemap";
import { cacheLife, cacheTag } from "next/cache";

import { graphql } from "../graphql";
import { query } from "./client";

const sitemapQuery = graphql(`
  query Sitemap($locale: String!, $skip: Int!) {
    pages: landingPageCollection(
      locale: $locale
      skip: $skip
      limit: 100
      order: sys_id_ASC
    ) {
      total
      items {
        sys {
          id
          publishedAt
        }
        path
      }
    }
    articles: articleCollection(
      locale: $locale
      skip: $skip
      limit: 100
      order: sys_id_ASC
    ) {
      total
      items {
        sys {
          id
          publishedAt
        }
        path
      }
    }
  }
`);

export async function getSitemapPages(): Promise<SitemapPage[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("contentful", "contentful:sitemap", "contentful:pages");
  const pages: SitemapPage[] = [];
  for (const locale of routing.locales) {
    let skip = 0;
    let total = 0;
    do {
      // oxlint-disable-next-line no-await-in-loop -- The response determines the next page.
      const data = await query(sitemapQuery, { locale, skip });
      for (const entry of [
        ...(data.pages?.items ?? []),
        ...(data.articles?.items ?? []),
      ]) {
        if (!entry?.path) {
          continue;
        }
        pages.push({
          id: entry.sys.id,
          lastModified: entry.sys.publishedAt ?? undefined,
          locale,
          path: entry.path,
        });
      }
      total = Math.max(data.pages?.total ?? 0, data.articles?.total ?? 0);
      skip += 100;
    } while (skip < total);
  }
  return pages;
}
