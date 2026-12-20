import { graphql } from "../../graphql";

export const ArticleTeaserFields = graphql(`
  fragment ArticleTeaserFields on Article @_unmask {
    __typename
    sys {
      id
      publishedAt
    }
    path
    title
    summary
    image {
      __typename
      sys {
        id
      }
      url
      width
      height
      description
    }
  }
`);

export const FeaturedArticlesBlock = graphql(
  `
    fragment FeaturedArticlesBlock on FeaturedArticles @_unmask {
      __typename
      sys {
        id
      }
      title
      body {
        json
      }
      articlesCollection(limit: 3) {
        items {
          ...ArticleTeaserFields
        }
      }
    }
  `,
  [ArticleTeaserFields]
);
