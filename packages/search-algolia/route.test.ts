import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import { createSearchRouteHandler } from "@repo/search/server";
import type { SearchRouteDependencies } from "@repo/search/server";
import { localization } from "@repo/site-config";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createAlgoliaSearchProvider } from "./product-provider";
import type { AlgoliaSearchProviderOptions } from "./provider";

const [{ currency, locale, storeKey }] = localization.storefronts;
const audience = {
  locale,
  product: {
    currency,
    priceAudienceIds: ["group:gold"],
    storeKey,
  },
} as const;

const localizedIndex =
  (baseName: string) => (searchAudience: { readonly locale: string }) =>
    `${baseName}_${searchAudience.locale}`;

const externalSearchRequestSchema = z.object({
  requests: z.array(
    z
      .object({
        filters: z.string().optional(),
        hitsPerPage: z.number().optional(),
        indexName: z.string(),
        page: z.number().optional(),
        query: z.string().optional(),
      })
      .passthrough()
  ),
});

describe("Algolia search proxy", () => {
  it("applies the verified pricing group and rejects client-supplied access filters", async () => {
    const [pricingAudience] = audience.product.priceAudienceIds;
    const selectedAudience = {
      ...audience,
      product: { ...audience.product, priceAudienceIds: [pricingAudience] },
    };
    const expectedAudienceFilter = `priceAudienceIds:"${pricingAudience}"`;
    const records = [
      {
        availability: "in-stock" as const,
        categories: [{ key: "excavators", label: { [locale]: "Excavators" } }],
        category: { [locale]: ["excavators"] },
        objectID: "authorized-product",
        price: { [currency]: 12_500 },
        priceAudienceIds: [pricingAudience],
        productCard: {
          availableForSale: true,
          id: "product-1",
          slug: { [locale]: "compact-excavator" },
          startingPrice: {
            [currency]: {
              centAmount: 1_250_000,
              currencyCode: currency,
            },
          },
          title: { [locale]: "Compact Excavator" },
        },
      },
      {
        availability: "in-stock" as const,
        categories: [{ key: "loaders", label: { [locale]: "Loaders" } }],
        category: { [locale]: ["loaders"] },
        objectID: "other-audience-product",
        price: { [currency]: 18_000 },
        priceAudienceIds: ["group:retail-id"],
        productCard: {
          availableForSale: true,
          id: "product-2",
          slug: { [locale]: "wheel-loader" },
          startingPrice: {
            [currency]: {
              centAmount: 1_800_000,
              currencyCode: currency,
            },
          },
          title: { [locale]: "Wheel Loader" },
        },
      },
    ];
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockImplementation(async (input) => {
        const { requests } =
          await externalSearchRequestSchema.parseAsync(input);
        return {
          results: requests.map((request) => ({
            hits:
              request.filters === expectedAudienceFilter
                ? records.filter((record) =>
                    selectedAudience.product.priceAudienceIds.some((value) =>
                      record.priceAudienceIds.includes(value)
                    )
                  )
                : records,
            hitsPerPage: request.hitsPerPage ?? 20,
            index: request.indexName,
            nbHits: request.filters === expectedAudienceFilter ? 1 : 2,
            nbPages: 1,
            page: request.page ?? 0,
            processingTimeMS: 1,
            query: request.query ?? "",
          })),
        };
      });
    const provider = createAlgoliaSearchProvider({
      client: { search },
      contentProjection: createCanonicalContentSearchProjection("content"),
      indices: {
        priceAscending: localizedIndex("catalog_price_asc"),
        priceDescending: localizedIndex("catalog_price_desc"),
        products: localizedIndex("catalog"),
        querySuggestions: localizedIndex("query_suggestions"),
      },
      priceCustomerGroupIds: ["contractors-id", "retail-id"],
    });
    const resolveAudience = vi
      .fn<SearchRouteDependencies["resolveAudience"]>()
      .mockResolvedValue(selectedAudience);
    const handler = createSearchRouteHandler({
      provider,
      resolveAudience,
    });

    const response = await handler(
      new Request(`https://shop.example.test/api/search/${locale}`, {
        body: JSON.stringify({
          requests: [
            {
              indexName: "products",
              params: { hitsPerPage: 12, query: "excavator" },
            },
          ],
        }),
        method: "POST",
      })
    );
    const payload: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(search).toHaveBeenCalledWith({
      requests: [
        expect.objectContaining({
          filters: expectedAudienceFilter,
          indexName: `catalog_${locale}`,
        }),
      ],
    });
    expect(payload).toMatchObject({
      results: [
        {
          hits: [
            {
              categories: [{ key: "excavators", label: "Excavators" }],
              objectID: "authorized-product",
              productCard: {
                id: "product-1",
                title: "Compact Excavator",
              },
            },
          ],
          index: "products",
          nbHits: 1,
        },
      ],
    });
    search.mockClear();
    const rejected = await handler(
      new Request(`https://shop.example.test/api/search/${locale}`, {
        body: JSON.stringify({
          requests: [
            {
              indexName: "products",
              params: { filters: 'priceAudienceIds:"group:retail-id"' },
            },
          ],
        }),
        method: "POST",
      })
    );
    expect(rejected.status).toBe(400);
    expect(search).not.toHaveBeenCalled();
  });
});
