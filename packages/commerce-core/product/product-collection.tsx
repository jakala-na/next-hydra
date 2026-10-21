import { CatalogRuntime } from "@repo/commerce-core/product/catalog-runtime";
import type {
  CategoryId,
  ProductId,
} from "@repo/commerce-core/product/identity";
import {
  ListProductCardsInput,
  ProductDiscovery,
} from "@repo/commerce-core/product/product-discovery";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import {
  ProductCollection as ProductCollectionView,
  ProductGrid,
} from "@repo/design-system/components/commerce/blocks/product-collection";
import type { Locale } from "@repo/i18n/types";
import { Effect, Schema } from "effect";
import { connection } from "next/server";
import type { ReactNode } from "react";

import { CommerceContextObservation } from "../commerce-context/commerce-context-observation";
import { toProductCardPresentation } from "./presentation";

interface ProductCollectionProps {
  readonly categoryId?: CategoryId;
  readonly description?: ReactNode;
  readonly excludeProductId?: ProductId;
  readonly limit?: number;
  readonly locale: Locale;
  readonly title: string;
}

type ProductCollectionGridProps = Omit<
  ProductCollectionProps,
  "description" | "title"
>;

const getProductCards = async ({
  categoryId,
  excludeProductId,
  limit = 3,
  locale,
}: ProductCollectionGridProps) => {
  await connection();

  let encodedInput: typeof ListProductCardsInput.Encoded = { limit };
  if (categoryId !== undefined) {
    encodedInput = { ...encodedInput, categoryId };
  }
  if (excludeProductId !== undefined) {
    encodedInput = { ...encodedInput, excludeProductId };
  }
  const input = Schema.decodeSync(ListProductCardsInput)(encodedInput);
  const { products, store } = await CatalogRuntime.run(
    locale,
    Effect.gen(function* () {
      const context = yield* CommerceContext;
      const discovery = yield* ProductDiscovery;
      const discoveredProducts = yield* discovery.listCards(input);

      return { products: discoveredProducts, store: context.store };
    })
  );

  return { products: products.map(toProductCardPresentation), store };
};

export const ProductCollectionGrid = async (
  props: ProductCollectionGridProps
) => {
  const { products, store } = await getProductCards(props);

  return (
    <>
      <CommerceContextObservation store={store} />
      {products.length === 0 ? null : (
        <ArchitectureBoundary
          name="Product collection"
          description="Loads products for the current store and customer on each request."
          caching="Uncached · per request"
          composition="commerce"
        >
          <ProductGrid products={products} />
        </ArchitectureBoundary>
      )}
    </>
  );
};

export const ProductCollection = async ({
  description,
  title,
  ...gridProps
}: ProductCollectionProps) => {
  const { products, store } = await getProductCards(gridProps);

  return (
    <>
      <CommerceContextObservation store={store} />
      {products.length === 0 ? null : (
        <ArchitectureBoundary
          name="Product collection"
          description="Loads products for the current store and customer on each request."
          caching="Uncached · per request"
          composition="commerce"
        >
          <ProductCollectionView
            title={title}
            description={description}
            products={products}
          />
        </ArchitectureBoundary>
      )}
    </>
  );
};
