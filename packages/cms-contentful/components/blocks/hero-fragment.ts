import { graphql } from "../../graphql";
import { CallToActionFields } from "../call-to-action-fragment";

export const HeroBlock = graphql(
  `
    fragment HeroBlock on Hero @_unmask {
      __typename
      sys {
        id
      }
      title
      tagline
      actionsCollection(limit: 2) {
        items {
          ...CallToActionFields
        }
      }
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
  `,
  [CallToActionFields]
);
