import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import {
  ProductCatalogSkeleton,
  ProductCollectionLayout,
} from "@repo/design-system/components/commerce/blocks/product-collection";
import type { Locale } from "@repo/i18n";
import { Option } from "effect";
import { Suspense } from "react";

import { graphql } from "../../graphql";
import type { ResultOf } from "../../graphql";
import { decodeCommerceCategoryId } from "../../lib/commerce-category";
import type { ComponentBaseProps } from "../types";
import { PreviewProductCollection } from "./preview-product-collection";

export const ProductCollectionBlock = graphql(`
  fragment ProductCollectionBlock on DynamicProductCollection @_unmask {
    __typename
    sys {
      id
    }
    title
    body {
      json
    }
    limit
    productCategory
  }
`);

export function productGridProps(
  data: ResultOf<typeof ProductCollectionBlock>,
  locale: Locale
) {
  const categoryId = decodeCommerceCategoryId(data.productCategory);
  return Option.isSome(categoryId)
    ? { categoryId: categoryId.value, limit: data.limit ?? 3, locale }
    : undefined;
}

export async function DynamicProductCollection({
  data,
  locale,
  livePreviewHelper,
  renderRichText,
}: ComponentBaseProps<ResultOf<typeof ProductCollectionBlock>>) {
  const settings = productGridProps(data, locale);
  if (!settings) {
    return null;
  }
  // Provisioning loads the fragment outside Next.js. Load the server-only grid at render time.
  const { ProductCollectionGrid } =
    await import("@repo/commerce-core/product/product-collection");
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
