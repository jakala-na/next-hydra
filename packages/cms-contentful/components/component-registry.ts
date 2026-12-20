import "server-only";
import { DynamicProductCollection } from "./blocks/dynamic-product-collection";
import { FeaturedArticles } from "./blocks/featured-articles";
import { Hero } from "./blocks/hero";
import { RichTextBlock } from "./blocks/rich-text";

export const componentMap = {
  DynamicProductCollection,
  FeaturedArticles,
  Hero,
  RichTextBlock,
} as const;

export const componentFragments = Object.values(componentMap).map(
  (component) => component.fragment
);
