import { productAttributeFacets } from "@repo/search/product-attribute-discovery";
import {
  decodeProductSearchHit,
  PRODUCT_HIT_ATTRIBUTES,
} from "@repo/search/product-contract";

import { createAlgoliaAnalyticsTags } from "../../analytics-tags";
import { createAlgoliaSearchIndices } from "../../index-graph";
import type { AlgoliaIndexStrategy } from "../../provider";
import { selectedPricingGroup } from "./pricing";

export const shopifyProductIndexScope = "store-locale" as const;

/** All company selectors arrive from the verified Commerce Context, never browser parameters. */
export const shopifyProductStrategiesFromEnvironment = (
  prefix: string | undefined
) => {
  const indices = createAlgoliaSearchIndices(prefix, shopifyProductIndexScope);
  const strategy = (
    physicalIndex: AlgoliaIndexStrategy["physicalIndex"]
  ): AlgoliaIndexStrategy => ({
    analyticsTags: createAlgoliaAnalyticsTags(prefix),
    attributesToRetrieve: PRODUCT_HIT_ATTRIBUTES,
    audienceFilter: (audience) =>
      `priceAudienceIds:${JSON.stringify(selectedPricingGroup(audience) ?? "public")}`,
    facetLabelFields: { category: "categoryLabels" },
    normalizeHit: (record, audience) => {
      const hit = decodeProductSearchHit(record);
      if (
        hit.productCard.startingPrice?.currencyCode !==
        audience.product?.currency
      ) {
        throw new Error(
          "Shopify search price currency does not match the Store; re-sync pricing"
        );
      }
      return hit;
    },
    physicalIndex,
    productFacetFields: () => ({
      availability: "availability",
      category: "category",
      price: "price",
      ...Object.fromEntries(
        productAttributeFacets().map(({ attribute, id }) => [
          id,
          `attributeFacets.${attribute.key}`,
        ])
      ),
    }),
  });
  return {
    products: strategy(indices.products),
    "products@price-asc": strategy(indices.priceAscending),
    "products@price-desc": strategy(indices.priceDescending),
  };
};
