import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import {
  ProductCatalogSkeleton,
  ProductCollectionLayout,
} from "@repo/design-system/components/commerce/blocks/product-collection";
import type { Locale } from "@repo/i18n";
/*{% if enabled.category %}*/
import { Option } from "effect";
/*{% endif %}*/
import { Suspense } from "react";

import { graphql } from "../../graphql";
import type { ResultOf } from "../../graphql";
/*{% echo imports %}*/
import { renderRichText } from "../../lib/utils/rich-text-utils";
import type { ComponentBaseProps } from "../../types";

export const ProductCollectionBlock = graphql(`
  fragment ProductCollectionBlock on LandingPageComponents @_unmask {
    ... on LandingPageComponentsDynamicProductCollection {
      DynamicProductCollection: dynamic_product_collection {
        heading
        limit
        description {
          json
        }
        /*{% if enabled.category %}*/product_category/*{% endif %}*/
      }
    }
  }
`);

type ProductCollectionData = NonNullable<
  Extract<
    ResultOf<typeof ProductCollectionBlock>,
    { DynamicProductCollection: unknown }
  >["DynamicProductCollection"]
>;

export async function DynamicProductCollection(
  props: {
    data: ProductCollectionData;
    locale: Locale;
  } & ComponentBaseProps
) {
  const { data, locale } = props;
  const { description, heading } = data;
  const title = heading ?? "";
  const descriptionJson = description?.json;
  /*{% if enabled.category %}*/
  /*{% echo slots.category | prepend: 'const categoryId = ' | append: '(data.product_category);' %}*/

  if (Option.isNone(categoryId)) {
    return null;
  }
  /*{% endif %}*/
  // Provisioning loads the fragment outside Next.js. Load the server-only grid at render time.
  const { ProductCollectionGrid } =
    await import("@repo/commerce-core/product/product-collection");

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
              /*{% if enabled.category %}*/
              categoryId={categoryId.value}
              /*{% endif %}*/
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
