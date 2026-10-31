// @vitest-environment node
import vm from "node:vm";

import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import { decodeProductSearchHit } from "@repo/search/product-contract";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import {
  createAlgoliaIndexGraph,
  createAlgoliaSearchIndices,
} from "../../index-graph";
import { createAlgoliaSearchProvider } from "../../provider";
import type { AlgoliaSearchProviderOptions } from "../../provider";
import {
  shopifyProductStrategiesFromEnvironment,
  withShopifyProductAvailability,
} from "./product-provider";
import { projectShopifyRecord } from "./transform";
import { shopifyTransformationSource } from "./transformation-source";

const record = {
  _bp: { c_1: { p: 5, cu: "USD" } },
  body_html_safe: "A durable daypack",
  clids: [1],
  collections: ["outdoor-packs"],
  handle: "outdoor-daypack",
  id: 123,
  image: "https://cdn.shopify.com/daypack.jpg",
  inventory_available: true,
  market_pricing_eur: { price: 72.5, variant_min_price: 45.5 },
  objectID: "456",
  price: 89.95,
  sku: "PACK-1",
  title: "Outdoor daypack",
  variants_min_price: 49.95,
};

describe("Shopify public catalog search", () => {
  it("executes the deployable transformation and returns the shared domain hit through the actual search adapter", async () => {
    const source = await shopifyTransformationSource({
      currency: "USD",
      locale: "en-US",
      shopCurrency: "USD",
    });
    const run: (record: object) => Promise<unknown> = vm.runInNewContext(
      `${source}; transform`,
      {}
    );
    const document = await run(record);
    const hit = decodeProductSearchHit(document);
    expect(hit.productCard).toMatchObject({
      availableForSale: true,
      id: "gid://shopify/Product/123",
      slug: "outdoor-daypack",
      startingPrice: { centAmount: 4995, currencyCode: "USD" },
      title: "Outdoor daypack",
    });
    expect(document).not.toHaveProperty("_bp");
    expect(document).not.toHaveProperty("clids");
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValue({
        results: [
          { hits: [document], facets: { category: { "outdoor-packs": 1 } } },
        ],
      });
    const provider = withShopifyProductAvailability(
      createAlgoliaSearchProvider({
        additionalStrategies: shopifyProductStrategiesFromEnvironment("demo"),
        client: { search },
        contentProjection:
          createCanonicalContentSearchProjection("demo--content"),
        indices: createAlgoliaSearchIndices("demo", "store-locale"),
      })
    );
    const result = await provider.search(
      [
        {
          indexName: "products",
          params: { query: "daypack", facets: ["category"] },
        },
      ],
      {
        locale: "en-US",
        product: {
          currency: "USD",
          priceAudienceIds: ["company-pricing-is-deferred"],
          storeKey: "default-store",
        },
      }
    );
    expect(result.results[0]).toMatchObject({ hits: [hit] });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith({
      requests: [
        expect.objectContaining({
          indexName: "demo--products--default-store--en-US",
          filters: 'priceAudienceIds:"public"',
          facets: ["category"],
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
            storeKey: "global",
            currency: "USD",
            locale: "en-US",
            isDefault: true,
          },
          { storeKey: "global", currency: "EUR", locale: "fr-FR" },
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
      { currency: "EUR", locale: "fr-FR", shopCurrency: "USD" }
    );
    expect(localized.productCard).toMatchObject({
      slug: "sac-a-dos",
      title: "Sac à dos",
      startingPrice: { centAmount: 4550, currencyCode: "EUR" },
    });
    expect(localized.objectID).toBe(record.objectID);
    expect(() =>
      projectShopifyRecord(
        { ...record, market_pricing_eur: undefined },
        { currency: "EUR", locale: "fr-FR", shopCurrency: "USD" }
      )
    ).toThrow("missing market pricing");
  });

  it("returns whole-product availability and minimum prices even when filtering and sorting selects an unavailable expensive variant", async () => {
    const context = { currency: "USD", locale: "en-US", shopCurrency: "USD" };
    const expensiveVariant = projectShopifyRecord(
      {
        ...record,
        price: 150,
        inventory_available: false,
        variants_min_price: 50,
      },
      context
    );
    const cheapVariant = projectShopifyRecord(
      { ...record, objectID: "457", price: 50, variants_min_price: 50 },
      context
    );
    expect(expensiveVariant.price).toBe(150);
    expect(cheapVariant.price).toBe(50);
    expect(expensiveVariant.productCard.startingPrice).toEqual(
      cheapVariant.productCard.startingPrice
    );
    const unavailableProduct = projectShopifyRecord(
      { ...record, id: 789, objectID: "790", inventory_available: false },
      context
    );
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValueOnce({
        results: [{ hits: [expensiveVariant, unavailableProduct], nbHits: 2 }],
      })
      .mockResolvedValueOnce({
        results: [
          {
            hits: [],
            facets: { "productCard.id": { [cheapVariant.productCard.id]: 1 } },
          },
        ],
      });
    const provider = withShopifyProductAvailability(
      createAlgoliaSearchProvider({
        additionalStrategies: shopifyProductStrategiesFromEnvironment("demo"),
        client: { search },
        contentProjection: createCanonicalContentSearchProjection("content"),
        indices: createAlgoliaSearchIndices("demo", "store-locale"),
      })
    );
    const response = await provider.search(
      [
        {
          indexName: "products@price-desc",
          params: {
            query: "daypack",
            facetFilters: ["availability:out-of-stock"],
            numericFilters: ["price>=100"],
          },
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
      nbHits: 2,
      hits: [
        {
          productCard: {
            availableForSale: true,
            startingPrice: { centAmount: 5000, currencyCode: "USD" },
          },
        },
        { productCard: { availableForSale: false } },
      ],
    });
    expect(search).toHaveBeenCalledTimes(2);
    expect(search).toHaveBeenNthCalledWith(2, {
      requests: [
        expect.objectContaining({
          indexName: "demo--products--default-store--en-US",
          analytics: false,
          clickAnalytics: false,
          distinct: false,
          facets: ["productCard.id"],
          facetFilters: [
            "availability:in-stock",
            [
              "productCard.id:gid://shopify/Product/123",
              "productCard.id:gid://shopify/Product/789",
            ],
          ],
          filters: 'priceAudienceIds:"public"',
          hitsPerPage: 0,
          query: "",
        }),
      ],
    });
  });

  it("reads native product-level prices and availability without requiring a variant price", async () => {
    const product = projectShopifyRecord(
      {
        ...record,
        id: undefined,
        objectID: "123",
        variants: [
          { inventory_available: false },
          { inventory_available: true },
        ],
        price: undefined,
        market_pricing_eur: {
          variants_min_price: 45.5,
          variants_max_price: 72.5,
        },
      },
      { currency: "EUR", locale: "fr-FR", shopCurrency: "USD" }
    );
    expect(product.productCard).toMatchObject({
      id: "gid://shopify/Product/123",
      availableForSale: true,
      startingPrice: { centAmount: 4550, currencyCode: "EUR" },
    });
    expect(() =>
      projectShopifyRecord(
        { ...record, variants_min_price: undefined },
        {
          currency: "USD",
          locale: "en-US",
          shopCurrency: "USD",
        }
      )
    ).toThrow("product minimum price");
  });

  it("does not query availability when there are no displayed products", async () => {
    const search = vi
      .fn<AlgoliaSearchProviderOptions["client"]["search"]>()
      .mockResolvedValue({ results: [{ hits: [] }] });
    const provider = withShopifyProductAvailability(
      createAlgoliaSearchProvider({
        additionalStrategies:
          shopifyProductStrategiesFromEnvironment(undefined),
        client: { search },
        contentProjection: createCanonicalContentSearchProjection("content"),
        indices: createAlgoliaSearchIndices(undefined, "store-locale"),
      })
    );
    await provider.search(
      [{ indexName: "content", params: { query: "company" } }],
      { locale: "en-US" }
    );
    expect(search).toHaveBeenCalledTimes(1);
  });
});
