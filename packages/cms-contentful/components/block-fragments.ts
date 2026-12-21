import { graphql } from "../graphql";
import { FeaturedArticlesBlock } from "./blocks/featured-articles-fragment";
import { HeroBlock } from "./blocks/hero-fragment";
import { ProductCollectionBlock } from "./blocks/product-collection-fragment";
import { RichText } from "./blocks/rich-text-fragment";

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
