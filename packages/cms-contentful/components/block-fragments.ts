import { graphql } from "../graphql";
import { ProductCollectionBlock } from "./blocks/dynamic-product-collection";
import { FeaturedArticlesBlock } from "./blocks/featured-articles";
import { HeroBlock } from "./blocks/hero";
import { RichText } from "./blocks/rich-text";

export const PageBlocks = graphql(
  `
    fragment PageBlocks on LandingPageComponentsItem @_unmask {
      __typename
      ...HeroBlock
      ...RichText
      ...FeaturedArticlesBlock
      ...ProductCollectionBlock
    }
  `,
  [HeroBlock, RichText, FeaturedArticlesBlock, ProductCollectionBlock]
);
