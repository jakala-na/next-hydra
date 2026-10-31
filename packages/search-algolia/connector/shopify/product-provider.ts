import type { SearchProvider } from "@repo/search/contract";
import {
  decodeProductSearchHit,
  isProductIndexAlias,
  PRODUCT_HIT_ATTRIBUTES,
  ProductSearchHit,
} from "@repo/search/product-contract";
import { Schema } from "effect";

import { createAlgoliaAnalyticsTags } from "../../analytics-tags";
import { createAlgoliaSearchIndices } from "../../index-graph";
import type { AlgoliaIndexStrategy } from "../../provider";

export const shopifyProductIndexScope = "store-locale" as const;
const availabilityIndex = "shopify-product-availability";
const maximumFacetValues = 1000;
const decodeProductHits = Schema.decodeUnknownSync(
  Schema.Array(ProductSearchHit)
);

/** Variant hits keep their filtering semantics; the displayed Card describes the whole Product. */
export const withShopifyProductAvailability = (
  provider: SearchProvider
): SearchProvider => ({
  search: async (batch, audience, signal) => {
    const response = await provider.search(batch, audience, signal);
    const productResults = new Map<number, readonly ProductSearchHit[]>();
    for (const [index, result] of response.results.entries()) {
      if (
        isProductIndexAlias(batch[index]?.indexName ?? "") &&
        "hits" in result
      ) {
        productResults.set(index, decodeProductHits(result.hits));
      }
    }
    const productIds = [
      ...new Set(
        [...productResults.values()].flatMap((hits) =>
          hits
            .filter(({ productCard }) => !productCard.availableForSale)
            .map(({ productCard }) => productCard.id)
        )
      ),
    ];
    if (productIds.length === 0) {
      return response;
    }
    const queries = [];
    for (
      let offset = 0;
      offset < productIds.length;
      offset += maximumFacetValues
    ) {
      const ids = productIds.slice(offset, offset + maximumFacetValues);
      queries.push({
        indexName: availabilityIndex,
        params: {
          analytics: false,
          clickAnalytics: false,
          distinct: false,
          facetFilters: [
            "availability:in-stock",
            ids.map((id) => `productId:${id}`),
          ],
          facetingAfterDistinct: false,
          facets: ["productId"],
          hitsPerPage: 0,
          maxValuesPerFacet: ids.length,
          query: "",
        },
      });
    }
    // This reads all available siblings, independently of the original query's variant filters.
    // Only displayed Product IDs are looked up, in one batch; no catalog browse or inventory guesses.
    const availability = await provider.search(queries, audience, signal);
    if (
      availability.results.some(
        (result) => result.exhaustiveFacetsCount === false
      )
    ) {
      throw new Error(
        "Shopify search could not determine complete Product availability"
      );
    }
    const availableProducts = new Set(
      availability.results.flatMap((result) =>
        Object.entries(
          ("facets" in result ? result.facets?.productId : undefined) ?? {}
        )
          .filter(([, count]) => count > 0)
          .map(([id]) => id)
      )
    );
    return {
      ...response,
      results: response.results.map((result, index) => {
        const hits = productResults.get(index);
        return hits === undefined
          ? result
          : {
              ...result,
              hits: hits.map((hit) => ({
                ...hit,
                productCard: {
                  ...hit.productCard,
                  availableForSale:
                    hit.productCard.availableForSale ||
                    availableProducts.has(hit.productCard.id),
                },
              })),
            };
      }),
    };
  },
});

/** Public market search is shared by consumers and company buyers in this first slice. */
export const shopifyProductStrategiesFromEnvironment = (
  prefix: string | undefined
) => {
  const indices = createAlgoliaSearchIndices(prefix, shopifyProductIndexScope);
  const strategy = (
    physicalIndex: AlgoliaIndexStrategy["physicalIndex"]
  ): AlgoliaIndexStrategy => ({
    analyticsTags: createAlgoliaAnalyticsTags(prefix),
    attributesToRetrieve: PRODUCT_HIT_ATTRIBUTES,
    audienceFilter: () => 'priceAudienceIds:"public"',
    normalizeHit: (record) => decodeProductSearchHit(record),
    physicalIndex,
    productFacetFields: () => ({
      availability: "availability",
      category: "category",
      price: "price",
    }),
  });
  return {
    [availabilityIndex]: {
      ...strategy(indices.products),
      analyticsTags: undefined,
      productFacetFields: () => ({
        availability: "availability",
        productId: "productCard.id",
      }),
    },
    products: strategy(indices.products),
    "products@price-asc": strategy(indices.priceAscending),
    "products@price-desc": strategy(indices.priceDescending),
  };
};
