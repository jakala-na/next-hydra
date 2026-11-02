import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import { describe, expect, it, vi } from "vitest";

import { createAlgoliaSearchIndices } from "../../index-graph";
import { createAlgoliaSearchProvider } from "../../provider";
import type { AlgoliaSearchProviderOptions } from "../../provider";
import { shopifyProductStrategiesFromEnvironment } from "./product-provider";
import { projectShopifyRecords } from "./transform";

const documents = projectShopifyRecords(
  {
    _bp: { c_1: { cu: "USD", p: 50 }, c_2: { cu: "USD", p: 75 } },
    clids: [1, 2],
    handle: "attachment",
    inventory_available: false,
    objectID: "123",
    title: "Attachment",
    variants: [
      {
        variantID: "456",
        price: 80,
        inventory_available: false,
        _bp: { c_1: { cu: "USD", p: 50 }, c_2: { cu: "USD", p: 75 } },
      },
      {
        variantID: "457",
        price: 100,
        inventory_available: false,
        _bp: { c_1: { cu: "USD", p: 90 }, c_2: { cu: "USD", p: 95 } },
      },
    ],
    variants_min_price: 80,
  },
  {
    currency: "USD",
    locale: "en-US",
    priceGroups: [
      { key: "gold", companyLocationIds: ["gid://shopify/CompanyLocation/1"] },
      {
        key: "standard",
        companyLocationIds: ["gid://shopify/CompanyLocation/2"],
      },
    ],
    shopCurrency: "USD",
  }
);

if (!Array.isArray(documents)) {
  throw new TypeError("Expected group records");
}
const [, document, standardDocument] = documents;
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
  createAlgoliaSearchProvider({
    additionalStrategies: shopifyProductStrategiesFromEnvironment("demo"),
    client: { search },
    contentProjection: createCanonicalContentSearchProjection("content"),
    indices: createAlgoliaSearchIndices("demo", "store-locale"),
  });

describe("selected company search pricing", () => {
  it("uses shared replicas and a verified pricing-group filter, retaining whole-product minima", async () => {
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValueOnce({ results: [{ hits: [document] }] })
      .mockResolvedValueOnce({ results: [{ hits: [standardDocument] }] });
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
    expect([first.results[0], second.results[0]]).toMatchObject([
      {
        hits: [
          {
            productCard: {
              availableForSale: false,
              startingPrice: { centAmount: 5000, currencyCode: "USD" },
            },
          },
        ],
      },
      {
        hits: [
          {
            productCard: {
              startingPrice: { centAmount: 7500, currencyCode: "USD" },
            },
          },
        ],
      },
    ]);
    expect(JSON.stringify([first, second])).not.toMatch(
      /companyPricing|companyLocationIds/u
    );
    expect(search).toHaveBeenCalledTimes(2);
    expect(search).toHaveBeenNthCalledWith(2, {
      requests: [
        expect.objectContaining({
          filters: 'priceAudienceIds:"group:standard"',
          indexName: "demo--products--local--en-US--USD--price-asc",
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
    if (!document) {
      throw new Error("Missing pricing-group fixture");
    }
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
