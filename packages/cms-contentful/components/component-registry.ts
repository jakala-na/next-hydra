import "server-only";
import {
  DynamicProductCollection,
  ProductCollectionBlock,
} from "./blocks/dynamic-product-collection";
import {
  FeaturedArticles,
  FeaturedArticlesBlock,
} from "./blocks/featured-articles";
import { Hero, HeroBlock } from "./blocks/hero";
import { RichTextBlock, RichText } from "./blocks/rich-text";

export const componentMap = {
  DynamicProductCollection,
  FeaturedArticles,
  Hero,
  RichTextBlock,
} as const;

export const componentFragments = [
  ProductCollectionBlock,
  FeaturedArticlesBlock,
  HeroBlock,
  RichText,
];
