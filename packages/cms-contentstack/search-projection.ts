import { defineContentSearchProjection } from "@repo/search/content-search-projection";
import type {
  ContentSearchProjection,
  ContentSearchProjectionFactory,
} from "@repo/search/content-search-projection";
import type { ContentSearchCard } from "@repo/search/contract";
import { decodeContentSearchHit } from "@repo/search/contract";
import { Schema } from "effect";

import { keys } from "./keys";
import type { SearchContentType } from "./recipe/search/types";

type MutableContentSearchCard = {
  -readonly [Key in keyof ContentSearchCard]: ContentSearchCard[Key];
};

const ContentstackContentRecord = Schema.Struct({
  _content_type: Schema.optional(Schema.String),
  content: Schema.Struct({
    description: Schema.optional(Schema.String),
    id: Schema.NonEmptyString,
    image: Schema.optional(
      Schema.Struct({
        altText: Schema.String,
        height: Schema.optional(Schema.Int),
        url: Schema.NonEmptyString,
        width: Schema.optional(Schema.Int),
      })
    ),
    path: Schema.String,
    published: Schema.optional(Schema.String),
    title: Schema.NonEmptyString,
  }),
  objectID: Schema.NonEmptyString,
});
const decodeContentstackContentRecord = Schema.decodeUnknownSync(
  ContentstackContentRecord
);

export interface ContentstackSearchProjectionOptions {
  readonly branch: string;
  readonly environment: string;
  readonly indexName: string;
  readonly contentTypes: readonly SearchContentType[];
}

/** Describes the Contentstack connector's existing Content index shape. */
export const createContentstackSearchProjection = ({
  branch,
  environment,
  indexName,
  contentTypes,
}: ContentstackSearchProjectionOptions): ContentSearchProjection => {
  const contentTypePath = (contentType: string) =>
    branch === "main" ? contentType : `${contentType}.${branch}`;
  const searchableAttributes = (locale: string) =>
    contentTypes.map(({ searchTextRoot }) => ({
      attribute: `${contentTypePath(searchTextRoot)}.${locale}`,
      ordered: true,
    }));

  return defineContentSearchProjection({
    attributesToRetrieve: ["objectID", "_content_type", "content"],
    filterAttributes: ["environment", "publish_details.locale"],
    filters: (audience) => [
      { attribute: "environment", values: [environment] },
      {
        attribute: "publish_details.locale",
        values: [audience.locale.toLowerCase()],
      },
    ],
    indexName: () => indexName,
    restrictSearchableAttributes: (audience) =>
      searchableAttributes(audience.locale).map(({ attribute }) => attribute),
    searchableAttributes: (locales) => locales.flatMap(searchableAttributes),
    toContentSearchHit: (record) => {
      const hit = decodeContentstackContentRecord(record);
      const contentCard: MutableContentSearchCard = {
        id: hit.content.id,
        path: hit.content.path,
        summary: hit.content.description ?? "",
        title: hit.content.title,
      };
      if (hit._content_type !== undefined) {
        contentCard.contentType = hit._content_type;
      }
      if (hit.content.image !== undefined) {
        contentCard.image = hit.content.image;
      }
      if (hit.content.published !== undefined) {
        contentCard.publishedAt = hit.content.published;
      }
      return decodeContentSearchHit({
        contentCard,
        objectID: hit.objectID,
      });
    },
  });
};

/** Runtime composition for the selected CMS provider. */
export const createContentSearchProjection =
  (
    contentTypes: readonly SearchContentType[]
  ): ContentSearchProjectionFactory =>
  (indexName) => {
    const config = keys();
    return createContentstackSearchProjection({
      branch: config.CONTENTSTACK_BRANCH,
      contentTypes,
      environment: config.CONTENTSTACK_ENVIRONMENT,
      indexName,
    });
  };
