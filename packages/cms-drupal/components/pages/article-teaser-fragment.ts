import { graphql } from "../../graphql";

export const articleTeaserFragment = graphql(`
  fragment DrupalArticleTeaser on NodeArticle {
    id
    title
    summary
    path
    created {
      time
    }
    image {
      __typename
      ... on MediaImage {
        mediaImage {
          url
          width
          height
          alt
        }
      }
    }
  }
`);
