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
import { renderRichText } from "../../lib/utils/rich-text-utils";
import type { ComponentBaseProps } from "../../types";
import { ProductCollectionBlock } from "./product-collection-fragment";

type ProductCollectionData = NonNullable<
  Extract<
    ResultOf<typeof ProductCollectionBlock>,
    { DynamicProductCollection: unknown }
  >["DynamicProductCollection"]
>;

export function DynamicProductCollection(
  props: {
    data: ProductCollectionData;
    locale: Locale;
  } & ComponentBaseProps
) {
  const { data, locale } = props;
  const { description, heading } = data;
  const title = heading ?? "";
  const descriptionJson = description?.json;
  const categoryId = decodeCommerceCategoryId(
    "product_category" in data ? data.product_category : undefined
  );

  if (Option.isNone(categoryId)) {
    return null;
  }

  return (
    <ArchitectureBoundary
      name="Product collection block"
      description="Renders products for the page’s configured collection."
      composition="cms"
    >
      <ProductCollectionLayout
        description={renderRichText(descriptionJson)}
        title={title}
      >
        <ArchitectureBoundary name="Product collection" streaming>
          <Suspense fallback={<ProductCatalogSkeleton />}>
            <ProductCollectionGrid
              categoryId={categoryId.value}
              limit={data.limit ?? 3}
              locale={locale}
            />
          </Suspense>
        </ArchitectureBoundary>
      </ProductCollectionLayout>
    </ArchitectureBoundary>
  );
}

DynamicProductCollection.fragment = ProductCollectionBlock;
DynamicProductCollection.contentField = "dynamic_product_collection";
