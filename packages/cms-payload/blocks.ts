import type { Block } from "payload";

import {
  hero,
  richText,
  featuredArticles,
  latestArticles,
} from "./block-schemas";
import { productCollection } from "./commerce-schema";

export const pageBlocks: Block[] = [
  hero,
  richText,
  featuredArticles,
  latestArticles,
  productCollection,
];
