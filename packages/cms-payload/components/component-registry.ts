import type { ComponentType } from "react";

import {
  hero,
  richText,
  featuredArticles,
  latestArticles,
} from "./blocks/editorial";
import type { BlockProps } from "./blocks/editorial";
import { productCollection } from "./blocks/product-collection";

export const blockRenderers = {
  featuredArticles,
  hero,
  latestArticles,
  productCollection,
  richText,
} satisfies Readonly<Record<string, ComponentType<BlockProps>>>;
