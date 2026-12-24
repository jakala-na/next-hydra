import { graphql } from "../graphql";
/*{% echo imports %}*/

export const PageBlocks = graphql(
  `
    fragment PageBlocks on LandingPageComponentsItem @_unmask {
      __typename
      /*{% echo slots.pageBlocks.spreads %}*/
    }
  `,
  [/*{% echo slots.pageBlocks.documents %}*/]
);
