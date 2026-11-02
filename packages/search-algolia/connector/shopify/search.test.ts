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
import { shopifyProductStrategiesFromEnvironment } from "./product-provider";
import { projectShopifyRecord } from "./transform";
import { shopifyTransformationSource } from "./transformation-source";

const record = {
  _bp: { c_1: { cu: "USD", p: 5 } },
  body_html_safe: "A durable daypack",
  clids: [1],
  collections: ["outdoor-packs"],
  handle: "outdoor-daypack",
  image: "https://cdn.shopify.com/daypack.jpg",
  inventory_available: true,
  market_pricing_eur: { variants_max_price: 72.5, variants_min_price: 45.5 },
  objectID: "123",
  title: "Outdoor daypack",
  variants: [
    { variantID: "456", price: 49.95, inventory_available: true },
    { variantID: "457", price: 89.95, inventory_available: false },
  ],
  variants_min_price: 49.95,
};

describe("Shopify public catalog search", () => {
  it("executes the deployable transformation and returns the shared domain hit through the actual search adapter", async () => {
    const source = await shopifyTransformationSource({
      currency: "USD",
      locale: "en-US",
      shopCurrency: "USD",
    });
    const document: unknown = await vm.runInNewContext(
      `${source}; transform(record)`,
      { record }
    );
    const hit = decodeProductSearchHit(document);
    expect(hit.productCard).toMatchObject({
      availableForSale: true,
      id: "gid://shopify/Product/123",
      slug: "outdoor-daypack",
      startingPrice: { centAmount: 4995, currencyCode: "USD" },
      title: "Outdoor daypack",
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
          facets: ["category"],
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
      { currency: "EUR", locale: "fr-FR", shopCurrency: "USD" }
    );
    expect(localized).toMatchObject({
      objectID: record.objectID,
      price: 45.5,
      productCard: {
        slug: "sac-a-dos",
        startingPrice: { centAmount: 4550, currencyCode: "EUR" },
        title: "Sac à dos",
      },
    });
    expect(() =>
      projectShopifyRecord(
        { ...record, market_pricing_eur: undefined },
        { currency: "EUR", locale: "fr-FR", shopCurrency: "USD" }
      )
    ).toThrow("missing market pricing");
  });

  it("uses the same product minimum for displayed prices, filtering and sorting with native product availability", async () => {
    const context = { currency: "USD", locale: "en-US", shopCurrency: "USD" };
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
      { currency: "EUR", locale: "fr-FR", shopCurrency: "USD" }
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
        }
      )
    ).toThrow("product minimum price");
  });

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
