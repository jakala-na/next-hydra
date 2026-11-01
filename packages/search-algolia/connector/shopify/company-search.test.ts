import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import { describe, expect, it, vi } from "vitest";

import { createAlgoliaSearchIndices } from "../../index-graph";
import { createAlgoliaSearchProvider } from "../../provider";
import type { AlgoliaSearchProviderOptions } from "../../provider";
import {
  shopifyProductStrategiesFromEnvironment,
  withShopifyProductCards,
} from "./product-provider";
import { projectShopifyRecords } from "./transform";

const documents = projectShopifyRecords(
  {
    _bp: { c_1: { cu: "USD", p: 50 }, c_2: { cu: "USD", p: 75 } },
    clids: [1, 2],
    handle: "attachment",
    id: "123",
    inventory_available: false,
    objectID: "456",
    price: 100,
    title: "Attachment",
    variants_min_price: 80,
  },
  {
    currency: "USD",
    locale: "en-US",
    shopCurrency: "USD",
    priceGroups: [
      { key: "gold", companyLocationIds: ["gid://shopify/CompanyLocation/1"] },
      {
        key: "standard",
        companyLocationIds: ["gid://shopify/CompanyLocation/2"],
      },
    ],
  }
);

if (!Array.isArray(documents)) throw new Error("Expected group records");
const document = documents[1];
const audience = (company: number) => ({
  locale: "en-US",
  product: {
    currency: "USD",
    priceAudienceIds: [company === 1 ? "group:gold" : "group:standard"],
    storeKey: "local",
  },
});
const createProvider = (
  search: AlgoliaSearchProviderOptions["client"]["search"]
) =>
  withShopifyProductCards(
    createAlgoliaSearchProvider({
      additionalStrategies: shopifyProductStrategiesFromEnvironment("demo"),
      client: { search },
      contentProjection: createCanonicalContentSearchProjection("content"),
      indices: createAlgoliaSearchIndices("demo", "store-locale"),
    })
  );

describe("selected company search pricing", () => {
  it("uses shared replicas and a verified pricing-group filter, retaining whole-product minima", async () => {
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValueOnce({ results: [{ hits: [document] }] })
      .mockResolvedValueOnce({
        results: [
          {
            facets: {
              availability: { "in-stock": 1 },
              priceCurrency: { USD: 2 },
            },
            facets_stats: {
              price: {
                avg: 40,
                max: 50,
                min: 30,
                sum: 80,
              },
            },
            hits: [],
          },
        ],
      })
      .mockResolvedValueOnce({ results: [{ hits: [document] }] })
      .mockResolvedValueOnce({
        results: [
          {
            facets: {
              availability: { "in-stock": 1 },
              priceCurrency: { USD: 2 },
            },
            facets_stats: {
              price: {
                avg: 70,
                max: 75,
                min: 65,
                sum: 140,
              },
            },
            hits: [],
          },
        ],
      });
    const provider = createProvider(search);
    const batch = [
      {
        indexName: "products@price-asc",
        params: {
          facetFilters: ["attribute.color:navy"],
          numericFilters: ["price>=20"],
          query: "attachment",
        },
      },
    ];
    const first = await provider.search(batch, audience(1));
    const second = await provider.search(batch, audience(2));
    expect(search).toHaveBeenNthCalledWith(1, {
      requests: [
        expect.objectContaining({
          attributesToRetrieve: ["objectID", "productCard", "categories"],
          facetFilters: ["attributeFacets.color:navy"],
          filters: 'priceAudienceIds:"group:gold"',
          indexName: "demo--products--local--en-US--USD--price-asc",
          numericFilters: ["price>=20"],
        }),
      ],
    });
    expect(first.results[0]).toMatchObject({
      hits: [
        {
          productCard: {
            availableForSale: true,
            startingPrice: { centAmount: 3000, currencyCode: "USD" },
          },
        },
      ],
    });
    expect(second.results[0]).toMatchObject({
      hits: [{ productCard: { startingPrice: { centAmount: 6500 } } }],
    });
    expect(JSON.stringify([first, second])).not.toMatch(
      /companyPricing|companyLocationIds/u
    );
    expect(search).toHaveBeenNthCalledWith(2, {
      requests: [
        expect.objectContaining({
          distinct: false,
          facetFilters: ["productCard.id:gid://shopify/Product/123"],
          filters: 'priceAudienceIds:"group:gold"',
          indexName: "demo--products--local--en-US",
          query: "",
        }),
      ],
    });
  });

  it("excludes company queries from shared suggestions analytics for CMS and suggestions as well as products", async () => {
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValue({ results: [{ hits: [] }, { hits: [] }] });
    await createProvider(search).search(
      [
        { indexName: "content", params: { query: "private procurement" } },
        { indexName: "query-suggestions", params: { query: "private" } },
      ],
      audience(1)
    );
    expect(search.mock.calls[0]?.[0]).toMatchObject({
      requests: [
        { analytics: false, clickAnalytics: false },
        { analytics: false, clickAnalytics: false },
      ],
    });
  });

  it("rejects mixed currencies in sibling variants instead of converting a foreign amount into Store currency", async () => {
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValueOnce({ results: [{ hits: [document] }] })
      .mockResolvedValueOnce({
        results: [
          {
            hits: [],
            facets: {
              availability: { "in-stock": 2 },
              priceCurrency: { USD: 1, EUR: 1 },
            },
            facets_stats: {
              price: {
                min: 10,
                max: 50,
                sum: 60,
                avg: 30,
              },
            },
          },
        ],
      });
    await expect(
      createProvider(search).search(
        [{ indexName: "products", params: { query: "" } }],
        audience(1)
      )
    ).rejects.toThrow("inconsistent currencies");
  });

  it.each([
    { priceAudienceIds: ["other"] },
    {
      priceAudienceIds: ["group:gold", "group:standard"],
    },
  ])(
    "rejects unrecognized or multiple company selectors: $priceAudienceIds",
    async ({ priceAudienceIds }) => {
      const search = vi.fn<AlgoliaSearchProviderOptions["client"]["search"]>();
      const provider = createProvider(search);
      await expect(
        provider.search([{ indexName: "products", params: { query: "" } }], {
          ...audience(1),
          product: { ...audience(1).product, priceAudienceIds },
        })
      ).rejects.toThrow(/Shopify search/u);
      expect(search).not.toHaveBeenCalled();
    }
  );

  it("rejects hits priced in a different currency", async () => {
    if (!document) throw new Error("Missing pricing-group fixture");
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValue({
        results: [
          {
            hits: [
              {
                ...document,
                productCard: {
                  ...document.productCard,
                  startingPrice: { centAmount: 1000, currencyCode: "EUR" },
                },
              },
            ],
          },
        ],
      });
    await expect(
      createProvider(search).search(
        [{ indexName: "products", params: { query: "" } }],
        audience(1)
      )
    ).rejects.toThrow("price currency");
  });
});
