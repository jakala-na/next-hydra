import type { Locale } from "@repo/i18n";
import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";

import { graphqlClient } from "../client";
import { graphql } from "../graphql";
import { transformLocale } from "./utils/transform-locale";

const pagesQuery = graphql(`
  query ContentstackSitemap($locale: String!, $skip: Int!) {
    all_landing_page(
      locale: $locale
      fallback_locale: false
      skip: $skip
      limit: 100
    ) {
      total
      items {
        url
        system {
          updated_at
        }
      }
    }
  }
`);

export async function getSitemapPages(locale: Locale) {
  "use cache";
  cacheLife("hours");
  cacheTag("landing_page");
  const pages = [];
  let skip = 0;
  while (true) {
    // oxlint-disable-next-line no-await-in-loop -- The result size determines the next offset.
    const { data, error } = await graphqlClient().query(pagesQuery, {
      locale: transformLocale(locale),
      skip,
    });
    if (error || !data) {
      throw new Error("Failed to list published Contentstack pages", {
        cause: error,
      });
    }
    const result = data.all_landing_page;
    const items = result?.items ?? [];
    for (const page of items) {
      if (page?.url) {
        const updated = page.system?.updated_at;
        pages.push({
          locale,
          path: page.url,
          updated: z.string().safeParse(updated).data,
        });
      }
    }
    skip += items.length;
    if (!items.length || skip >= (result?.total ?? 0)) {
      return pages;
    }
  }
}
