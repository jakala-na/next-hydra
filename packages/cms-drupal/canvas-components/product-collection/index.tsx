import { ProductCollectionGrid } from "@repo/commerce-core/product/product-collection";
import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import {
  ProductCatalogSkeleton,
  ProductCollectionLayout,
} from "@repo/design-system/components/commerce/blocks/product-collection";
import { getLocale } from "@repo/i18n";
import { Option } from "effect";
import { Suspense } from "react";

import type { CanvasComponentProps } from "../../generated/canvas-component-props";
import { decodeCommerceCategoryId } from "../../lib/commerce-category";

type CanvasProductCollectionProps = CanvasComponentProps<"product-collection">;

type ProductCollectionContentProps = Pick<
  Parameters<typeof ProductCollectionGrid>[0],
  "categoryId" | "limit"
>;

async function ProductCollectionContent({
  categoryId,
  limit,
}: ProductCollectionContentProps) {
  return (
    <ProductCollectionGrid
      categoryId={categoryId}
      limit={limit}
      locale={await getLocale()}
    />
  );
}

export default function CanvasProductCollection(
  props: CanvasProductCollectionProps
) {
  const categoryId = decodeCommerceCategoryId(props.categoryId);
  if (Option.isNone(categoryId)) {
    return null;
  }

  return (
    <ArchitectureBoundary
      name="Product collection block"
      description="Uses Canvas settings to select the product collection."
      composition="cms"
    >
      <ProductCollectionLayout
        description={props.description}
        title={props.title}
      >
        <ArchitectureBoundary name="Product collection" streaming>
          <Suspense fallback={<ProductCatalogSkeleton />}>
            <ProductCollectionContent
              categoryId={categoryId.value}
              limit={props.limit}
            />
          </Suspense>
        </ArchitectureBoundary>
      </ProductCollectionLayout>
    </ArchitectureBoundary>
  );
}
