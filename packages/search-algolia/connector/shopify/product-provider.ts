import type { SearchProvider } from "@repo/search/contract";
import { productAttributeFacets } from "@repo/search/product-attribute-discovery";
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
import { minorUnits, selectedPricingGroup } from "./pricing";

export const shopifyProductIndexScope = "store-locale" as const;
const availabilityIndex = "shopify-product-availability";
const maximumFacetValues = 1000;
const decodeProductHits = Schema.decodeUnknownSync(
  Schema.Array(ProductSearchHit)
);

/** Variant hits keep their filtering semantics; the displayed Card describes the whole Product. */
export const withShopifyProductCards = (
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
    const company =
      productResults.size > 0 ? selectedPricingGroup(audience) : undefined;
    if (company !== undefined && productResults.size > 0) {
      const hits = [...productResults.values()].flat();
      const ids = [...new Set(hits.map((hit) => hit.productCard.id))];
      const chunks = Array.from(
        { length: Math.ceil(ids.length / 50) },
        (_, index) => ids.slice(index * 50, (index + 1) * 50)
      );
      const summaryBatches = await Promise.all(
        chunks.map(async (chunk) => {
          const details = await provider.search(
            chunk.map((id) => ({
              indexName: availabilityIndex,
              params: {
                analytics: false,
                clickAnalytics: false,
                distinct: false,
                facetFilters: [`productId:${id}`],
                facetingAfterDistinct: false,
                facets: ["availability", "price", "priceCurrency"],
                hitsPerPage: 0,
                query: "",
              },
            })),
            audience,
            signal
          );
          return details.results.map((result, index) => {
            const id = chunk[index];
            const stats = Schema.decodeUnknownSync(
              Schema.Struct({
                facets_stats: Schema.Struct({
                  price: Schema.Struct({ min: Schema.Finite }),
                }),
              })
            )(result);
            if (!id || result.exhaustiveFacetsCount === false) {
              throw new Error("Incomplete Shopify company Product summary");
            }
            const currencies = Object.keys(
              ("facets" in result ? result.facets?.priceCurrency : undefined) ??
                {}
            );
            if (
              currencies.length !== 1 ||
              currencies[0] !== audience.product?.currency
            ) {
              throw new Error(
                "Shopify company Product prices have inconsistent currencies; re-sync B2B pricing"
              );
            }
            return [
              id,
              {
                available:
                  (("facets" in result
                    ? result.facets?.availability?.["in-stock"]
                    : undefined) ?? 0) > 0,
                price: stats.facets_stats.price.min,
              },
            ] as const;
          });
        })
      );
      const summaries = new Map(summaryBatches.flat());
      return {
        ...response,
        results: response.results.map((result, index) => {
          const items = productResults.get(index);
          return items === undefined
            ? result
            : {
                ...result,
                hits: items.map((hit) => {
                  const summary = summaries.get(hit.productCard.id);
                  if (!summary || !audience.product) {
                    throw new Error("Missing Shopify company Product summary");
                  }
                  return {
                    ...hit,
                    productCard: {
                      ...hit.productCard,
                      availableForSale: summary.available,
                      startingPrice: {
                        centAmount: minorUnits(
                          summary.price,
                          audience.product.currency
                        ),
                        currencyCode: audience.product.currency,
                      },
                    },
                  };
                }),
              };
        }),
      };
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
  const availability = strategy(indices.products);
  return {
    [availabilityIndex]: {
      ...availability,
      analyticsTags: undefined,
      productFacetFields: (
        audience: Parameters<typeof selectedPricingGroup>[0]
      ) => ({
        ...availability.productFacetFields?.(audience),
        priceCurrency: "priceCurrency",
        productId: "productCard.id",
      }),
    },
    products: strategy(indices.products),
    "products@price-asc": strategy(indices.priceAscending),
    "products@price-desc": strategy(indices.priceDescending),
  };
};
