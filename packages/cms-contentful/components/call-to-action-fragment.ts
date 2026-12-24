import { graphql } from "../graphql";

export const CallToActionFields = graphql(`
  fragment CallToActionFields on CallToAction @_unmask {
    __typename
    sys {
      id
    }
    label
    externalUrl
    internalContent {
      __typename
      ... on Article {
        sys {
          id
        }
        path
      }
      ... on LandingPage {
        sys {
          id
        }
        path
      }
    }
  }
`);
