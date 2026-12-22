import type { Locale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import type { SitemapPage } from "@repo/seo/sitemap";
import type { CombinedError } from "@urql/core";
import { Option, Schema } from "effect";
import { cacheLife, cacheTag } from "next/cache";

import { graphqlClient } from "../client";
import { graphql } from "../graphql";
import { transformLocale } from "./utils/transform-locale";

/** The most entries Contentstack returns at once. */
const PAGE_SIZE = 100;

const sitemapQuery = graphql(`
  query Sitemap($locale: String!, $skip: Int!, $limit: Int!) {
    all_landing_page(locale: $locale, skip: $skip, limit: $limit) {
      total
      items {
        url
        system {
          uid
          locale
          updated_at
        }
      }
    }
    all_article(locale: $locale, skip: $skip, limit: $limit) {
      total
      items {
        url
        system {
          uid
          locale
          updated_at
        }
      }
    }
  }
`);

/** Whether the stack lacks the requested language, which a site can add before its content. */
function isUnknownLocale(error: CombinedError): boolean {
  return error.graphQLErrors.some(({ extensions }) =>
    JSON.stringify(extensions).includes("INVALID_LOCALE")
  );
}

async function localePages(locale: Locale): Promise<SitemapPage[]> {
  const cmsLocale = transformLocale(locale);
  const pages: SitemapPage[] = [];
  let skip = 0;
  let total = 0;
  do {
    // oxlint-disable-next-line no-await-in-loop -- The total is only known from the first page.
    const { data, error } = await graphqlClient().query(sitemapQuery, {
      limit: PAGE_SIZE,
      locale: cmsLocale,
      skip,
    });
    if (error && isUnknownLocale(error)) {
      return [];
    }
    if (error) {
      throw new Error("Failed to list the Contentstack pages", {
        cause: error,
      });
    }
    const lists = [data?.all_landing_page, data?.all_article];
    total = Math.max(...lists.map((list) => list?.total ?? 0));
    for (const entry of lists.flatMap((list) => list?.items ?? [])) {
      const { system, url } = entry ?? {};
      // Contentstack can answer with the entry another language falls back to.
      if (url && system?.uid && system.locale === cmsLocale) {
        pages.push({
          id: system.uid,
          lastModified: Option.getOrUndefined(
            Schema.decodeUnknownOption(Schema.String)(system.updated_at)
          ),
          locale,
          path: url,
        });
      }
    }
    skip += PAGE_SIZE;
  } while (skip < total);
  return pages;
}

/** Every published page, in each language it's written in. */
export async function getSitemapPages(): Promise<SitemapPage[]> {
  "use cache";
  cacheLife("cms");
  cacheTag("contentstack", "contentstack:sitemap", "landing_page", "article");
  const pages = await Promise.all(routing.locales.map(localePages));
  return pages.flat();
}
