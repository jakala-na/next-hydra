import { CategoryId } from "@repo/commerce-core/product";
import { ProductCollectionGrid } from "@repo/commerce-core/product/product-collection";
import {
  ProductCatalogSkeleton,
  ProductCollectionLayout,
} from "@repo/design-system/components/commerce/blocks/product-collection";
import { Option, Schema } from "effect";
import { Suspense } from "react";

import type { BlockProps } from "./editorial";

export function productCollection({ block, locale }: BlockProps) {
  if (block.blockType !== "productCollection") {
    return null;
  }
  const raw = block.categoryId?.trim();
  const category = raw
    ? Schema.decodeUnknownOption(CategoryId)(raw)
    : Option.some(undefined);
  if (Option.isNone(category)) {
    return null;
  }
  return (
    <ProductCollectionLayout
      title={block.title}
      description={block.description}
    >
      <Suspense fallback={<ProductCatalogSkeleton />}>
        <ProductCollectionGrid
          categoryId={category.value}
          limit={block.limit ?? undefined}
          locale={locale}
        />
      </Suspense>
    </ProductCollectionLayout>
  );
}
