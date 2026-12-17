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
        _bp: { c_1: { cu: "USD", p: 50 }, c_2: { cu: "USD", p: 75 } },
        inventory_available: false,
        price: 80,
        variantID: "456",
      },
      {
        _bp: { c_1: { cu: "USD", p: 90 }, c_2: { cu: "USD", p: 95 } },
        inventory_available: false,
        price: 100,
        variantID: "457",
      },
    ],
    variants_min_price: 80,
  },
  {
    currency: "USD",
    locale: "en-US",
    priceGroups: [
      { companyLocationIds: ["gid://shopify/CompanyLocation/1"], key: "gold" },
      {
        companyLocationIds: ["gid://shopify/CompanyLocation/2"],
        key: "standard",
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

describe("sale price projection", () => {
  it.each([false, true])(
    "resolves market reference prices with company price override = %s",
    (override) => {
      const records = projectShopifyRecords(
        {
          _bp: override ? { c_1: { cu: "EUR", p: 17.95 } } : {},
          clids: [1],
          handle: "bottle",
          inventory_available: true,
          market_pricing_eur: { variants_min_price: 21.95 },
          objectID: "1",
          title: "Bottle",
          variants: [
            {
              _bp: override ? { c_1: { cp: 25, cu: "EUR", p: 17.95 } } : {},
              compare_at_price: 100,
              market_pricing_eur: { compare_at_price: 30, price: 21.95 },
              price: 24,
            },
            {
              _bp: override ? { c_1: { cp: 22, cu: "EUR", p: 19.95 } } : {},
              compare_at_price: 120,
              market_pricing_eur: { compare_at_price: 28, price: 25 },
              price: 26,
            },
          ],
          variants_min_price: 24,
        },
        {
          currency: "EUR",
          locale: "fr-FR",
          priceGroups: [
            {
              companyLocationIds: ["gid://shopify/CompanyLocation/1"],
              key: "trade",
            },
          ],
          shopCurrency: "USD",
        }
      );
      expect(records).toMatchObject([
        {
          price: 21.95,
          productCard: {
            regularStartingPrice: { centAmount: 3000, currencyCode: "EUR" },
          },
        },
        {
          price: override ? 17.95 : 21.95,
          productCard: {
            regularStartingPrice: {
              centAmount: override ? 2500 : 3000,
              currencyCode: "EUR",
            },
          },
        },
      ]);
    }
  );

  it("indexes the cheapest effective deal and its own compare-at amount per pricing group", () => {
    const records = projectShopifyRecords(
      {
        _bp: { c_1: { cu: "USD", p: 50 } },
        clids: [1],
        handle: "deal",
        inventory_available: true,
        objectID: "1",
        title: "Deal",
        variants: [
          {
            _bp: { c_1: { cp: 90, cu: "USD", p: 70 } },
            compare_at_price: 100,
            price: 80,
          },
          {
            _bp: { c_1: { cp: 75, cu: "USD", p: 50 } },
            compare_at_price: 120,
            price: 90,
          },
        ],
        variants_min_price: 80,
      },
      {
        currency: "USD",
        locale: "en-US",
        priceGroups: [
          {
            companyLocationIds: ["gid://shopify/CompanyLocation/1"],
            key: "trade",
          },
        ],
        shopCurrency: "USD",
      }
    );
    expect(records).toMatchObject([
      {
        price: 80,
        productCard: {
          regularStartingPrice: { centAmount: 10_000 },
          startingPrice: { centAmount: 8000 },
        },
      },
      {
        price: 50,
        productCard: {
          regularStartingPrice: { centAmount: 7500 },
          startingPrice: { centAmount: 5000 },
        },
      },
    ]);
  });
});
