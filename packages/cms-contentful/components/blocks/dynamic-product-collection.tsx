import { ProductCollectionGrid } from "@repo/commerce-core/product/product-collection";
import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import {
  ProductCatalogSkeleton,
  ProductCollectionLayout,
} from "@repo/design-system/components/commerce/blocks/product-collection";
import type { Locale } from "@repo/i18n";
import { Option } from "effect";
import { Suspense } from "react";

import type { ResultOf } from "../../graphql";
import { decodeCommerceCategoryId } from "../../lib/commerce-category";
import type { ComponentBaseProps } from "../types";
import { PreviewProductCollection } from "./preview-product-collection";
import { ProductCollectionBlock } from "./product-collection-fragment";

export function productGridProps(
  data: ResultOf<typeof ProductCollectionBlock>,
  locale: Locale
) {
  const categoryId = decodeCommerceCategoryId(data.productCategory);
  return Option.isSome(categoryId)
    ? { categoryId: categoryId.value, limit: data.limit ?? 3, locale }
    : undefined;
}

export function DynamicProductCollection({
  data,
  locale,
  livePreviewHelper,
  renderRichText,
}: ComponentBaseProps<ResultOf<typeof ProductCollectionBlock>>) {
  const settings = productGridProps(data, locale);
  if (!settings) {
    return null;
  }
  const description = renderRichText(data.body);
  const grid = (
    <ArchitectureBoundary name="Product collection" streaming>
      <Suspense fallback={<ProductCatalogSkeleton />}>
        <ProductCollectionGrid {...settings} />
      </Suspense>
    </ArchitectureBoundary>
  );
  return (
    <ArchitectureBoundary
      name="Product collection block"
      description="Renders products for the page’s configured collection."
      composition="cms"
    >
      {livePreviewHelper ? (
        <PreviewProductCollection
          data={data}
          locale={locale}
          description={description}
          livePreviewProps={livePreviewHelper.getUIProps({
            description: "body",
            products: "productCategory",
            title: "title",
          })}
        >
          {grid}
        </PreviewProductCollection>
      ) : (
        <ProductCollectionLayout
          description={description}
          title={data.title ?? ""}
        >
          {grid}
        </ProductCollectionLayout>
      )}
    </ArchitectureBoundary>
  );
}

DynamicProductCollection.fragment = ProductCollectionBlock;
