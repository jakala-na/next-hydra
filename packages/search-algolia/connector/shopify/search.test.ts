// @vitest-environment node
import vm from "node:vm";

import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import { searchFacetLabels } from "@repo/search/contract";
import { decodeProductSearchHit } from "@repo/search/product-contract";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import {
  createAlgoliaIndexGraph,
  createAlgoliaSearchIndices,
} from "../../index-graph";
import { createAlgoliaSearchProvider } from "../../provider";
import type { AlgoliaSearchProviderOptions } from "../../provider";
import { shopifyProductStrategiesFromEnvironment } from "./product-provider";
import { projectShopifyRecord } from "./transform";
import { shopifyTransformationSource } from "./transformation-source";

const categories = [{ id: "42", key: "outdoor-packs", label: "Outdoor packs" }];

const encodeLabel = (key: string, label: string) =>
  JSON.stringify({ key, label });

const record = {
  _bp: { c_1: { cu: "USD", p: 5 } },
  body_html_safe: "A durable daypack",
  clids: [1],
  collection_ids: [42],
  collections: ["translated-handle-does-not-identify-the-category"],
  handle: "outdoor-daypack",
  image: "https://cdn.shopify.com/daypack.jpg",
  inventory_available: true,
  market_pricing_eur: { variants_max_price: 72.5, variants_min_price: 45.5 },
  objectID: "123",
  title: "Outdoor daypack",
  variants: [
    {
      variantID: "456",
      price: 49.95,
      inventory_available: true,
      market_pricing_eur: { price: 45.5, compare_at_price: 0 },
    },
    {
      variantID: "457",
      price: 89.95,
      inventory_available: false,
      market_pricing_eur: { price: 72.5, compare_at_price: 0 },
    },
  ],
  variants_min_price: 49.95,
};

describe("Shopify public catalog search", () => {
  it("rejects conflicting record labels instead of choosing whichever hit or facet arrives first", async () => {
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValue({
        results: [
          {
            hits: [],
            facets: {
              categoryLabels: {
                [encodeLabel("outdoor-packs", "Packs")]: 1,
                [encodeLabel("outdoor-packs", "Sacs")]: 1,
              },
            },
          },
        ],
      });
    const provider = createAlgoliaSearchProvider({
      additionalStrategies: shopifyProductStrategiesFromEnvironment("demo"),
      client: { search },
      contentProjection: createCanonicalContentSearchProjection("content"),
      indices: createAlgoliaSearchIndices("demo", "store-locale"),
    });
    await expect(
      provider.search(
        [{ indexName: "products", params: { facets: ["category"] } }],
        {
          locale: "en-US",
          product: {
            currency: "USD",
            priceAudienceIds: [],
            storeKey: "public",
          },
        }
      )
    ).rejects.toThrow("Conflicting search labels");
  });

  it("requires a fresh collection snapshot instead of guessing labels from handles", () => {
    expect(() =>
      projectShopifyRecord(record, {
        currency: "USD",
        locale: "en-US",
        shopCurrency: "USD",
        categories: [],
      })
    ).toThrow("run search provision again");
    expect(() =>
      projectShopifyRecord(
        { ...record, collection_ids: undefined },
        {
          currency: "USD",
          locale: "en-US",
          shopCurrency: "USD",
          categories,
        }
      )
    ).toThrow("requires native collection_ids");
  });

  it("returns labels for disjunctive facet values outside the hits page without exposing unrelated collections", async () => {
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValue({
        results: [
          {
            hits: [],
            facets: {
              category: { "outdoor-packs": 3 },
              categoryLabels: {
                [encodeLabel("outdoor-packs", "Sacs de randonnée")]: 3,
              },
            },
          },
          {
            hits: [],
            facets: {
              category: { bottles: 2 },
              categoryLabels: { [encodeLabel("bottles", "Gourdes")]: 2 },
            },
          },
          {
            hits: [],
            facets: { category: { private: 1 } },
            userData: [{ banner: "CMS content" }],
          },
        ],
      });
    const provider = createAlgoliaSearchProvider({
      additionalStrategies: shopifyProductStrategiesFromEnvironment("demo"),
      client: { search },
      contentProjection: createCanonicalContentSearchProjection("content"),
      indices: createAlgoliaSearchIndices("demo", "store-locale"),
    });
    const response = await provider.search(
      [
        { indexName: "products@price-asc", params: { facets: ["category"] } },
        {
          indexName: "products@price-asc",
          params: { facets: ["category"], hitsPerPage: 0 },
        },
        { indexName: "content", params: { query: "packs" } },
      ],
      {
        locale: "fr-FR",
        product: {
          currency: "EUR",
          priceAudienceIds: ["group:gold"],
          storeKey: "global",
        },
      }
    );
    const [first, , content] = response.results;
    expect(
      searchFacetLabels(
        first && "userData" in first ? first.userData : undefined
      )
    ).toEqual({
      category: {
        "outdoor-packs": "Sacs de randonnée",
        bottles: "Gourdes",
      },
    });
    expect(response.results[0]).toMatchObject({
      facets: { category: { "outdoor-packs": 3 } },
    });
    expect(
      content && "userData" in content ? content.userData : undefined
    ).toEqual([{ banner: "CMS content" }]);
    expect(search).toHaveBeenCalledWith({
      requests: [
        expect.objectContaining({
          filters: 'priceAudienceIds:"group:gold"',
          facets: ["category", "categoryLabels"],
        }),
        expect.objectContaining({
          filters: 'priceAudienceIds:"group:gold"',
          facets: ["category", "categoryLabels"],
        }),
        expect.objectContaining({ indexName: "content" }),
      ],
    });
  });

  it("executes the deployable transformation and returns the shared domain hit through the actual search adapter", async () => {
    const source = await shopifyTransformationSource();
    const context = {
      currency: "USD",
      locale: "en-US",
      shopCurrency: "USD",
      categories,
    };
    const document: unknown = await vm.runInNewContext(
      `${source}; transform(record, helper)`,
      {
        record,
        helper: {
          secrets: {
            get: (name: string) =>
              name === "CONFIGURATION" ? JSON.stringify(context) : undefined,
          },
        },
      }
    );
    const hit = decodeProductSearchHit(document);
    expect(hit.productCard).toMatchObject({
      availableForSale: true,
      id: "gid://shopify/Product/123",
      slug: "outdoor-daypack",
      startingPrice: { centAmount: 4995, currencyCode: "USD" },
      title: "Outdoor daypack",
    });
    expect(document).toMatchObject({
      categories: [{ key: "outdoor-packs", label: "Outdoor packs" }],
      category: ["outdoor-packs"],
      categoryLabels: [encodeLabel("outdoor-packs", "Outdoor packs")],
    });
    expect(JSON.stringify(document)).not.toMatch(/_bp|clids/u);
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValue({
        results: [
          { facets: { category: { "outdoor-packs": 1 } }, hits: [document] },
        ],
      });
    const provider = createAlgoliaSearchProvider({
      additionalStrategies: shopifyProductStrategiesFromEnvironment("demo"),
      client: { search },
      contentProjection:
        createCanonicalContentSearchProjection("demo--content"),
      indices: createAlgoliaSearchIndices("demo", "store-locale"),
    });
    const result = await provider.search(
      [
        {
          indexName: "products",
          params: { facets: ["category"], query: "daypack" },
        },
      ],
      {
        locale: "en-US",
        product: {
          currency: "USD",
          priceAudienceIds: [],
          storeKey: "default-store",
        },
      }
    );
    expect(result.results[0]).toMatchObject({ hits: [hit] });
    expect(search).toHaveBeenCalledExactlyOnceWith({
      requests: [
        expect.objectContaining({
          facets: ["category", "categoryLabels"],
          filters: 'priceAudienceIds:"public"',
          indexName: "demo--products--default-store--en-US",
        }),
      ],
    });
  });

  it("keeps distinct market/language projections and combined CMS suggestions for the same Store", async () => {
    const graph = await Effect.runPromise(
      createAlgoliaIndexGraph(
        "demo",
        ["en-US", "fr-FR"],
        createCanonicalContentSearchProjection("content"),
        [
          {
            currency: "USD",
            isDefault: true,
            locale: "en-US",
            storeKey: "global",
          },
          { currency: "EUR", locale: "fr-FR", storeKey: "global" },
        ],
        "store-locale"
      )
    );
    expect(graph.productPrimaries.map(({ indexName }) => indexName)).toEqual([
      "demo--products--global--en-US",
      "demo--products--global--fr-FR",
    ]);
    expect(
      graph.querySuggestions[1]?.sources.map(({ indexName }) => indexName)
    ).toEqual(["demo--products--global--fr-FR", "content"]);
    const localized = projectShopifyRecord(
      { ...record, handle: "sac-a-dos", title: "Sac à dos" },
      {
        currency: "EUR",
        locale: "fr-FR",
        shopCurrency: "USD",
        categories: [
          { id: "42", key: "outdoor-packs", label: "Sacs de randonnée" },
        ],
      }
    );
    expect(localized).toMatchObject({
      objectID: record.objectID,
      price: 45.5,
      categories: [{ key: "outdoor-packs", label: "Sacs de randonnée" }],
      productCard: {
        slug: "sac-a-dos",
        startingPrice: { centAmount: 4550, currencyCode: "EUR" },
        title: "Sac à dos",
      },
    });
    expect(() =>
      projectShopifyRecord(
        { ...record, market_pricing_eur: undefined },
        {
          currency: "EUR",
          locale: "fr-FR",
          shopCurrency: "USD",
          categories: [
            { id: "42", key: "outdoor-packs", label: "Sacs de randonnée" },
          ],
        }
      )
    ).toThrow("missing market pricing");
  });

  it("uses the same product minimum for displayed prices, filtering and sorting with native product availability", async () => {
    const context = {
      currency: "USD",
      locale: "en-US",
      shopCurrency: "USD",
      categories,
    };
    const available = projectShopifyRecord(record, context);
    const unavailable = projectShopifyRecord(
      { ...record, inventory_available: false, objectID: "789" },
      context
    );
    expect(available.price).toBe(49.95);
    expect(available.productCard.startingPrice).toEqual({
      centAmount: 4995,
      currencyCode: "USD",
    });
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValue({
        results: [{ hits: [available, unavailable], nbHits: 2 }],
      });
    const provider = createAlgoliaSearchProvider({
      additionalStrategies: shopifyProductStrategiesFromEnvironment("demo"),
      client: { search },
      contentProjection: createCanonicalContentSearchProjection("content"),
      indices: createAlgoliaSearchIndices("demo", "store-locale"),
    });
    const response = await provider.search(
      [
        {
          indexName: "products@price-asc",
          params: { numericFilters: ["price>=20"], query: "daypack" },
        },
      ],
      {
        locale: "en-US",
        product: {
          currency: "USD",
          priceAudienceIds: [],
          storeKey: "default-store",
        },
      }
    );
    expect(response.results[0]).toMatchObject({
      hits: [
        {
          productCard: {
            availableForSale: true,
            startingPrice: available.productCard.startingPrice,
          },
        },
        { productCard: { availableForSale: false } },
      ],
      nbHits: 2,
    });
    expect(search).toHaveBeenCalledExactlyOnceWith({
      requests: [
        expect.objectContaining({
          filters: 'priceAudienceIds:"public"',
          indexName: "demo--products--default-store--en-US--USD--price-asc",
          numericFilters: ["price>=20"],
        }),
      ],
    });
  });

  it("requires the native minimum in the requested market currency", () => {
    const product = projectShopifyRecord(
      {
        ...record,
        market_pricing_eur: {
          variants_max_price: 72.5,
          variants_min_price: 45.5,
        },
        objectID: "123",
      },
      {
        currency: "EUR",
        locale: "fr-FR",
        shopCurrency: "USD",
        categories: [
          { id: "42", key: "outdoor-packs", label: "Sacs de randonnée" },
        ],
      }
    );
    expect(product.productCard).toMatchObject({
      availableForSale: true,
      id: "gid://shopify/Product/123",
      startingPrice: { centAmount: 4550, currencyCode: "EUR" },
    });
    expect(() =>
      projectShopifyRecord(
        { ...record, variants_min_price: undefined },
        {
          currency: "USD",
          locale: "en-US",
          shopCurrency: "USD",
          categories,
        }
      )
    ).toThrow("product minimum price");
  });

  it.each([
    {
      label: "a regular-priced single variant",
      marketVariants: [{ price: 21.95, compare_at_price: 0 }],
      expectedReference: undefined,
    },
    {
      label: "a sale on the cheapest variant",
      marketVariants: [
        { price: 21.95, compare_at_price: 30 },
        { price: 25, compare_at_price: 28 },
      ],
      expectedReference: 3000,
    },
    {
      label: "tied sale prices with different reference prices",
      marketVariants: [
        { price: 21.95, compare_at_price: 30 },
        { price: 21.95, compare_at_price: 28 },
      ],
      expectedReference: 2800,
    },
    {
      label: "a regular-priced variant tied for the cheapest price",
      marketVariants: [
        { price: 21.95, compare_at_price: 30 },
        { price: 21.95, compare_at_price: 0 },
      ],
      expectedReference: undefined,
    },
  ])(
    "projects contextual variant price pairs for $label through the deployable transformer",
    async ({ marketVariants, expectedReference }) => {
      const context = {
        currency: "EUR",
        locale: "fr-FR",
        shopCurrency: "USD",
        categories,
      };
      const input = {
        ...record,
        market_pricing_eur: {
          variants_min_price: 21.95,
          variants_max_price: Math.max(
            ...marketVariants.map(({ price }) => price)
          ),
          variants_compare_at_price_min: Math.min(
            ...marketVariants.map(({ compare_at_price }) => compare_at_price)
          ),
        },
        variants: marketVariants.map((market, index) => ({
          variantID: String(456 + index),
          price: 100 + index,
          compare_at_price: 150 + index,
          market_pricing_eur: market,
          inventory_available: true,
        })),
      };
      const source = await shopifyTransformationSource();
      const document: unknown = await vm.runInNewContext(
        `${source}; transform(record, helper)`,
        {
          record: input,
          helper: {
            secrets: {
              get: (name: string) =>
                name === "CONFIGURATION" ? JSON.stringify(context) : undefined,
            },
          },
        }
      );
      const hit = decodeProductSearchHit(document);
      expect(hit.productCard.startingPrice).toEqual({
        centAmount: 2195,
        currencyCode: "EUR",
      });
      expect(hit.productCard.regularStartingPrice).toEqual(
        expectedReference === undefined
          ? undefined
          : { centAmount: expectedReference, currencyCode: "EUR" }
      );
      expect(document).toMatchObject({ price: 21.95 });
    }
  );

  it("searches content independently of commerce audience", async () => {
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValue({ results: [{ hits: [] }] });
    const provider = createAlgoliaSearchProvider({
      additionalStrategies: shopifyProductStrategiesFromEnvironment(undefined),
      client: { search },
      contentProjection: createCanonicalContentSearchProjection("content"),
      indices: createAlgoliaSearchIndices(undefined, "store-locale"),
    });
    await provider.search(
      [{ indexName: "content", params: { query: "company" } }],
      { locale: "en-US" }
    );
    expect(search).toHaveBeenCalledOnce();
  });
});
