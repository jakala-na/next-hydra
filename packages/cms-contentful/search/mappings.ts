import type { Block, Inline, Text } from "@contentful/rich-text-types";
import type { ContentWrite } from "@repo/search-algolia/content-indexer";
import { decodeContentSearchHit } from "@repo/search/contract";

import { imageProps } from "../components/image-props";
import { ArticleFields } from "../components/pages/article-fragment";
import { graphql } from "../graphql";
import type { ResultOf } from "../graphql";
import { readDocument } from "../lib/fields";

export const contentTypes = ["article", "landingPage"] as const;
export type ContentType = (typeof contentTypes)[number];

// Select linked fields here. A publication only refreshes the owning record.
export const searchFields = graphql(
  `
    fragment SearchFields on Entry @_unmask {
      __typename
      sys {
        id
        publishedAt
      }
      ... on Article {
        ...ArticleFields
      }
      ... on LandingPage {
        title
        path
      }
    }
  `,
  [ArticleFields]
);

type Entry = ResultOf<typeof searchFields>;

export interface SearchScope {
  space: string;
  environment: string;
  locale: string;
  homepage: string;
  maxRecordBytes: number;
}

export const objectID = (scope: SearchScope, id: string) =>
  `ctfl:${scope.space}:${scope.environment}:${id}:${scope.locale}`;

function textOf(node: Block | Inline | Text): string {
  return node.nodeType === "text"
    ? node.value
    : node.content.map(textOf).join(" ");
}

// Count the escaped JSON bytes, without splitting UTF-8 characters.
function fitText(text: string, budget: number) {
  let available = budget;
  let end = 0;
  for (const character of text) {
    available -= Buffer.byteLength(JSON.stringify(character)) - 2;
    if (available < 0) {
      break;
    }
    end += character.length;
  }
  return text.slice(0, end);
}

export function mapEntry(
  scope: SearchScope,
  entry: Entry
): ContentWrite | undefined {
  if (entry.__typename !== "Article" && entry.__typename !== "LandingPage") {
    return;
  }
  const { id } = entry.sys;
  const homepage = scope.homepage.trim().replaceAll(/^\/+|\/+$/gu, "");
  const path = entry.path === `/${homepage}` ? "/" : entry.path;
  if (
    !path ||
    !/^\/(?!\/)/u.test(path) ||
    /[?#\\]/u.test(path) ||
    path.startsWith("/api/") ||
    !entry.title?.trim()
  ) {
    throw new Error(`Invalid title or public path for Contentful entry ${id}.`);
  }
  const article = entry.__typename === "Article" ? entry : undefined;
  const image = imageProps(article?.image ?? null);
  const body = {
    contentCard: {
      contentType: article ? "article" : "landingPage",
      id,
      image: image && { ...image, altText: "" },
      path,
      summary: "",
      title: entry.title.trim(),
    },
    locales: [scope.locale],
    objectID: objectID(scope, id),
    searchText: "",
  };
  // Reserve the required card fields first, then prioritize the summary over body text.
  const remaining = () =>
    scope.maxRecordBytes - Buffer.byteLength(JSON.stringify(body));
  const available = remaining();
  if (available < 0) {
    throw new Error(
      `Contentful entry ${id} exceeds the ${scope.maxRecordBytes}-byte search record budget.`
    );
  }
  body.contentCard.summary = fitText(article?.summary ?? "", available);
  if (body.contentCard.image && image) {
    body.contentCard.image.altText = fitText(image.altText, remaining());
  }
  const document = readDocument(article?.body ?? null);
  if (document) {
    body.searchText = fitText(
      textOf(document).replaceAll(/\s+/gu, " ").trim(),
      remaining()
    );
  }
  return {
    action: "updateObject",
    body: {
      ...decodeContentSearchHit(body),
      locales: body.locales,
      searchText: body.searchText,
    },
  };
}
