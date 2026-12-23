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
        id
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
