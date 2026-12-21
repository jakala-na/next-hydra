import { storeConfiguration } from "@repo/commerce-core/store";
import {
  createCanonicalContentSearchProjection,
  defineContentSearchProjection,
} from "@repo/search/content-search-projection";
import { localization } from "@repo/site-config";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  createAlgoliaIndexGraph,
  createAlgoliaSearchIndices,
} from "./index-graph";

const contentProjection = (deployment: string) =>
  createCanonicalContentSearchProjection(`${deployment}--content`);

function firstStorefront(): (typeof storeConfiguration)[number] {
  const [storefront] = storeConfiguration;
  if (storefront === undefined) {
    throw new Error("Expected at least one configured Store");
  }
  return storefront;
}

describe(createAlgoliaIndexGraph, () => {
  it("uses base index names when the prefix is empty", () => {
    const { locale, storeKey } = firstStorefront();
    const graph = Effect.runSync(
      createAlgoliaIndexGraph(
        "",
        [locale],
        createCanonicalContentSearchProjection("content"),
        storeConfiguration
      )
    );
    const analyticsTags = [`locale:${locale.toLowerCase()}`];

    expect({
      content: graph.contentIndices[0]?.indexName,
      primary: graph.productPrimaries[0]?.indexName,
      querySuggestions: graph.querySuggestions[0]?.indexName,
      sources: graph.querySuggestions[0]?.sources,
    }).toEqual({
      content: "content",
      primary: `products--${storeKey}`,
      querySuggestions: `query-suggestions--${storeKey}--${locale}`,
      sources: [
        { analyticsTags, indexName: `products--${storeKey}` },
        { analyticsTags, indexName: "content" },
      ],
    });
  });

  it("derives every Store and locale from the domain configuration", () => {
    const graph = Effect.runSync(
      createAlgoliaIndexGraph(
        "development",
        storeConfiguration.map(({ locale }) => locale),
        contentProjection("development"),
        storeConfiguration
      )
    );
    const storeKeys = new Set(
      storeConfiguration.map(({ storeKey }) => storeKey)
    );
    const storeCurrencies = new Set(
      storeConfiguration.map(
        ({ currency, storeKey }) => `${storeKey}\u0000${currency}`
      )
    );
    expect({
      contentIndexName: graph.contentIndices[0]?.indexName,
      firstSuggestionSources: graph.querySuggestions[0]?.sources,
      primaryCount: graph.productPrimaries.length,
      queryableCount: graph.queryableIndexNames.length,
      replicaCount: graph.productPrimaries.flatMap(({ replicas }) => replicas)
        .length,
      suggestionCount: graph.querySuggestions.length,
    }).toEqual({
      contentIndexName: "development--content",
      firstSuggestionSources: [
        {
          analyticsTags: [
            `environment:development|locale:${storeConfiguration[0]?.locale.toLowerCase()}`,
          ],
          indexName: `development--products--${storeConfiguration[0]?.storeKey}`,
        },
        {
          analyticsTags: [
            `environment:development|locale:${storeConfiguration[0]?.locale.toLowerCase()}`,
          ],
          indexName: "development--content",
        },
      ],
      primaryCount: storeKeys.size,
      queryableCount:
        storeKeys.size +
        storeCurrencies.size * 2 +
        storeConfiguration.length +
        1,
      replicaCount: storeCurrencies.size * 2,
      suggestionCount: storeConfiguration.length,
    });
  });

  it("uses the same Store, locale, and currency topology as runtime resolution", () => {
    const storefront = firstStorefront();
    const graph = Effect.runSync(
      createAlgoliaIndexGraph(
        "preview",
        [storefront.locale],
        contentProjection("preview"),
        storeConfiguration
      )
    );
    const audience = {
      locale: storefront.locale,
      product: {
        currency: storefront.currency,
        priceAudienceIds: ["public"],
        storeKey: storefront.storeKey,
      },
    };
    const runtime = createAlgoliaSearchIndices("preview");
    const [suggestions] = graph.querySuggestions;

    expect(runtime.products(audience)).toBe(suggestions?.sources[0]?.indexName);
    expect(runtime.priceAscending(audience)).toBe(
      graph.productPrimaries[0]?.replicas.find(
        ({ currency, sort }) =>
          currency === storefront.currency && sort === "price-asc"
      )?.indexName
    );
    expect(contentProjection("preview").indexName(audience)).toBe(
      suggestions?.sources[1]?.indexName
    );
    expect(runtime.querySuggestions(audience)).toBe(suggestions?.indexName);
    expect(contentProjection("preview").indexName(audience)).toBe(
      graph.contentIndices[0]?.indexName
    );
  });

  it("provisions each distinct CMS-selected Content index once", () => {
    const locales = [
      ...new Set(storeConfiguration.map(({ locale }) => locale)),
    ];
    const localeSpecificProjection = defineContentSearchProjection({
      ...contentProjection("demo"),
      indexName: ({ locale }) => `demo--content--${locale}`,
    });
    const graph = Effect.runSync(
      createAlgoliaIndexGraph(
        "demo",
        locales,
        localeSpecificProjection,
        storeConfiguration
      )
    );

    expect(graph.contentIndices).toEqual(
      locales.map((locale) => ({
        indexName: localeSpecificProjection.indexName({ locale }),
        locales: [locale],
      }))
    );
    expect(graph.querySuggestions.length).toBeGreaterThan(0);
    for (const { locale, sources } of graph.querySuggestions) {
      expect(sources[1]?.indexName).toBe(
        localeSpecificProjection.indexName({ locale })
      );
    }
  });

  it("rejects a locale requested more than once", () => {
    const storefront = firstStorefront();

    const error = Effect.runSync(
      createAlgoliaIndexGraph(
        "development",
        [storefront.locale, storefront.locale],
        contentProjection("development"),
        storeConfiguration
      ).pipe(Effect.flip)
    );
    expect(error).toMatchObject({ reason: "duplicate-locale" });
  });

  it("returns a typed failure for an invalid index prefix", () => {
    const error = Effect.runSync(
      createAlgoliaIndexGraph(
        "invalid--prefix",
        [localization.defaultLocale],
        contentProjection("invalid"),
        storeConfiguration
      ).pipe(Effect.flip)
    );

    expect(error).toMatchObject({
      _tag: "AlgoliaProvisioningInputError",
      reason: "invalid-segment",
    });
  });

  it("rejects ambiguous duplicate Store and locale pairs", () => {
    const storefront = firstStorefront();

    const error = Effect.runSync(
      createAlgoliaIndexGraph(
        "development",
        [storefront.locale],
        contentProjection("development"),
        [storefront, storefront]
      ).pipe(Effect.flip)
    );
    expect(error).toMatchObject({ reason: "duplicate-storefront" });
  });

  it("maps a locale without a Store mapping to the default Store", () => {
    const defaultStorefront = storeConfiguration.find(
      ({ isDefault, locale }) =>
        isDefault && locale === localization.defaultLocale
    );
    if (defaultStorefront === undefined) {
      throw new Error("Expected a default Store for the default locale");
    }
    const { currency, locale, storeKey } = defaultStorefront;
    const unmappedLocale = `${locale}-unmapped`;
    const graph = Effect.runSync(
      createAlgoliaIndexGraph(
        "development",
        [unmappedLocale],
        contentProjection("development"),
        storeConfiguration
      )
    );

    expect(graph.productPrimaries).toEqual([
      expect.objectContaining({
        indexName: `development--products--${storeKey}`,
        storefronts: [{ currency, locale }],
      }),
    ]);
    expect(graph.querySuggestions).toEqual([
      expect.objectContaining({
        indexName: `development--query-suggestions--${storeKey}--${unmappedLocale}`,
        locale: unmappedLocale,
      }),
    ]);
    expect(graph.contentIndices).toEqual([
      { indexName: "development--content", locales: [unmappedLocale] },
    ]);
  });
});
