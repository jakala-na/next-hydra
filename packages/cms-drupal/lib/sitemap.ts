import type { Locale } from "@repo/i18n";
import { gql } from "@urql/core";
import { cacheLife, cacheTag } from "next/cache";

import { graphqlClient } from "../client";
import { toContentPath } from "./content-path";
import { toDrupalLangcode } from "./locale";

const lists = ["canvasPages", "nodeArticles", "nodeLandingPages"] as const;
type Listing = {
  pages: {
    nodes: {
      changed: { time: string };
      langcode: { id: string };
      path: string | null;
    }[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  };
};

async function listPages(list: (typeof lists)[number], locale: Locale) {
  const query = gql<Listing, { after: string | null; langcode: string }>`
    query DrupalSitemap($after: Cursor, $langcode: String!) {
      pages: ${list}(first: 100, after: $after, langcode: $langcode) {
        nodes { changed { time } langcode { id } path }
        pageInfo { hasNextPage endCursor }
      }
    }
  `;
  const langcode = toDrupalLangcode(locale);
  const pages = [];
  let after: string | null = null;
  const cursors = new Set<string>();
  while (true) {
    // oxlint-disable-next-line no-await-in-loop -- Each page requires its predecessor's cursor.
    const { data, error } = await graphqlClient().query(query, {
      after,
      langcode,
    });
    if (error || !data) {
      throw new Error("Failed to list published Drupal pages", {
        cause: error,
      });
    }
    for (const node of data.pages.nodes) {
      if (node.langcode.id !== langcode || !node.path) {
        continue;
      }
      const path = toContentPath(node.path);
      if (path !== "/site-shell") {
        pages.push({ locale, path, updated: node.changed.time });
      }
    }
    const info: Listing["pages"]["pageInfo"] = data.pages.pageInfo;
    if (!info.hasNextPage) {
      return pages;
    }
    if (!info.endCursor || cursors.has(info.endCursor)) {
      throw new Error("Drupal sitemap cursor did not advance");
    }
    after = info.endCursor;
    cursors.add(info.endCursor);
  }
}

export async function getSitemapPages(locale: Locale) {
  "use cache";
  cacheLife("hours");
  cacheTag("node_list", "canvas_page_list");
  const results = await Promise.all(
    lists.map(async (list) => await listPages(list, locale))
  );
  return results.flat();
}
