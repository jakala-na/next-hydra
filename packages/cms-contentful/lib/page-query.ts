import { PageBlocks } from "../components/block-fragments";
import { ArticleFields } from "../components/pages/article-fragment";
import { graphql } from "../graphql";

export const pageQuery = graphql(
  `
    query Page($path: String!, $locale: String!, $preview: Boolean!) {
      landingPageCollection(
        preview: $preview
        locale: $locale
        where: { path: $path }
        limit: 2
      ) {
        items {
          __typename
          sys {
            id
          }
          title
          path
          componentsCollection(limit: 100) {
            items {
              __typename
              ...PageBlocks
            }
          }
        }
      }
      articleCollection(
        preview: $preview
        locale: $locale
        where: { path: $path }
        limit: 2
      ) {
        items {
          ...ArticleFields
        }
      }
    }
  `,
  [ArticleFields, PageBlocks]
);

export const referencesQuery = graphql(
  `
    query RichTextReferences(
      $entries: [String!]!
      $assets: [String!]!
      $hasEntries: Boolean!
      $hasAssets: Boolean!
      $locale: String!
      $preview: Boolean!
    ) {
      entryCollection(
        where: { sys: { id_in: $entries } }
        preview: $preview
        locale: $locale
        limit: 100
      ) @include(if: $hasEntries) {
        items {
          __typename
          ...PageBlocks
          ... on Article {
            sys {
              id
            }
            title
            path
          }
          ... on LandingPage {
            sys {
              id
            }
            title
            path
          }
        }
      }
      assetCollection(
        where: { sys: { id_in: $assets } }
        preview: $preview
        locale: $locale
        limit: 100
      ) @include(if: $hasAssets) {
        items {
          __typename
          sys {
            id
          }
          url
          width
          height
          description
          title
        }
      }
    }
  `,
  [PageBlocks]
);
