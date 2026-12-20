import { graphql } from "../../graphql";

export const RichText = graphql(`
  fragment RichText on RichTextBlock @_unmask {
    __typename
    sys {
      id
    }
    body {
      json
    }
  }
`);
