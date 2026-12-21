import { graphql } from "../../graphql";
/*{% echo imports %}*/

export const landingPageQuery = graphql(
  `
    query PageQuery($url: String, $locale: String!) {
      all_landing_page(
        locale: $locale
        fallback_locale: true
        limit: 1
        where: { url: $url }
      ) {
        items {
          title
          display_title
          hide_display_title
          seo_title
          seo_description
          url
          components {
            __typename
            /*{% echo slots.pageBlocks.spreads %}*/
          }
          system {
            uid
            content_type_uid
            locale
          }
        }
      }
    }
  `,
  [/*{% echo slots.pageBlocks.documents %}*/]
);
