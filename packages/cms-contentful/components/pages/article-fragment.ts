import { graphql } from "../../graphql";

export const ArticleFields = graphql(`
  fragment ArticleFields on Article @_unmask {
    __typename
    sys {
      id
    }
    title
    path
    summary
    body {
      json
    }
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
