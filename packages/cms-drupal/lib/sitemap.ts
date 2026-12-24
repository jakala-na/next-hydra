import type { Locale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import type { SitemapPage } from "@repo/seo/sitemap";
import { gql as dynamicGql } from "@urql/core";
import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";

import { graphqlClient } from "../client";
import { SITE_SHELL_PATH } from "./canvas-page";
import { toContentPath } from "./content-path";
import { toDrupalLangcode } from "./locale";

/** The GraphQL lists of content with pages of its own. */
const pageLists = ["canvasPages", "nodeArticles", "nodeLandingPages"] as const;
type PageList = (typeof pageLists)[number];

// GraphQL variables cannot select a field name. Only interpolate a field from
// pageLists here. gql.tada handles static documents, and pagesResult checks this response.
const pagesQuery = (list: PageList) => dynamicGql`
  query DrupalSitemap($after: Cursor, $langcode: String!) {
    pages: ${list}(after: $after, first: 100, langcode: $langcode) {
      nodes {
        changed {
          time
        }
        langcode {
          id
        }
        metatag {
          ... on MetaTagValue {
            attributes {
              content
              name
            }
          }
        }
        path
        uuid
      }
      pageInfo {
        endCursor
        hasNextPage
      }
    }
  }
`;

const pagesResult = z.object({
  pages: z.object({
    nodes: z.array(
      z.object({
        changed: z.object({ time: z.string() }),
        langcode: z.object({ id: z.string() }),
        metatag: z.array(
          z.object({
            attributes: z
              .object({
                content: z.string().nullish(),
                name: z.string().nullish(),
              })
              .optional(),
          })
        ),
        path: z.string().nullish(),
        uuid: z.string(),
      })
    ),
    pageInfo: z.object({
      endCursor: z.string().nullish(),
      hasNextPage: z.boolean(),
    }),
  }),
});

async function publishedPages(
  list: PageList,
  locale: Locale
): Promise<SitemapPage[]> {
  const query = pagesQuery(list);
  const langcode = toDrupalLangcode(locale);
  const pages: SitemapPage[] = [];
  let after: string | null | undefined;
  let hasNextPage = true;
  while (hasNextPage) {
    // oxlint-disable-next-line no-await-in-loop -- Each request starts where the last one ended.
    const { data, error } = await graphqlClient().query<unknown>(query, {
      after,
      langcode,
    });
    if (error) {
      throw new Error(`Failed to list Drupal's ${list}`, { cause: error });
    }
    const { nodes, pageInfo } = pagesResult.parse(data).pages;
    for (const { changed, langcode: language, metatag, path, uuid } of nodes) {
      const isHidden = metatag.some(
        ({ attributes }) =>
          attributes?.name === "robots" &&
          attributes.content?.includes("noindex")
      );
      const contentPath = path ? toContentPath(path) : undefined;
      // Drupal also lists content that has no language.
      if (
        contentPath &&
        contentPath !== SITE_SHELL_PATH &&
        language.id === langcode &&
        !isHidden
      ) {
        pages.push({
          id: uuid,
          lastModified: changed.time,
          locale,
          path: contentPath,
        });
      }
    }
    ({ endCursor: after, hasNextPage } = pageInfo);
  }
  return pages;
}

/** Every published page search engines may index, in each language it's written in. */
export async function getSitemapPages(): Promise<SitemapPage[]> {
  "use cache";
  cacheLife("cms");
  cacheTag(
    "node_list",
    "node_list:article",
    "node_list:landing_page",
    "canvas_page_list"
  );

  const pages = await Promise.all(
    routing.locales.flatMap((locale) =>
      pageLists.map(async (list) => await publishedPages(list, locale))
    )
  );
  return pages.flat();
}
