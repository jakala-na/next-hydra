import { graphql } from "../../graphql";

export const DrupalHeroSection = graphql(`
  fragment DrupalHeroSection on ParagraphHero {
    tagline
    heroHeading: heading
    heroDescription: description
    actions {
      title
      url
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
