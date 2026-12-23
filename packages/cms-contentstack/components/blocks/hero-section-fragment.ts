import { graphql } from "../../graphql";

export const HeroSectionBlock = graphql(`
  fragment HeroSectionBlock on LandingPageComponents @_unmask {
    ... on LandingPageComponentsHeroSection {
      HeroSection: hero_section {
        tagline
        title
        description {
          json
        }
        imageConnection {
          edges {
            node {
              ... on SysAsset {
                __typename
                system {
                  uid
                }
                url
                dimension {
                  width
                  height
                }
              }
            }
          }
        }
        image_alt
        cta {
          label
          internal_contentConnection {
            edges {
              node {
                ... on LandingPage {
                  system {
                    uid
                    content_type_uid
                    locale
                  }
                  url
                  title
                }
              }
            }
          }
          external_url
        }
      }
    }
  }
`);
