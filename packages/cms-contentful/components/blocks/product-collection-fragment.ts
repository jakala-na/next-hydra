import { graphql } from "../../graphql";

export const ProductCollectionBlock = graphql(`
  fragment ProductCollectionBlock on DynamicProductCollection @_unmask {
    __typename
    sys {
      id
    }
    title
    body {
      json
    }
    limit
    productCategory
  }
`);
