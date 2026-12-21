import { ConfigProvider, Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
  makeCommerceSearchIndexingSource,
  withCompanySearchIndexing,
} from "./search-indexing";

const config = Effect.succeed(
  ConfigProvider.fromUnknown({
    SHOPIFY_ADMIN_ACCESS_TOKEN: "test-token",
    SHOPIFY_COMPANY_PURCHASING_POLICIES: JSON.stringify([
      {
        currency: "USD",
        key: "gold-policy",
        label: "Gold",
        locale: "en-US",
        pricingCatalogId: "gid://shopify/MarketCatalog/1",
        pricingGroupKey: "gold",
        pricingMarketId: "gid://shopify/Market/1",
        storeKey: "default-store",
      },
    ]),
    SHOPIFY_STORE_DOMAIN: "demo.myshopify.com",
  })
);
const decodeRequest = Schema.decodeUnknownSync(
  Schema.Struct({
    query: Schema.String,
    variables: Schema.Record(Schema.String, Schema.Json),
  })
);

const sourceFixture = (
  publishedLocales = ["en", "es", "fr", "de", "it", "pt-PT", "nl"]
) => {
  const calls: {
    query: string;
    variables: Readonly<Record<string, Schema.Json>>;
  }[] = [];
  const fetchApi: typeof fetch = async (input, init) => {
    const body = decodeRequest(await new Request(input, init).json());
    calls.push(body);
    if (body.query.includes("SearchShopContext")) {
      return Response.json({ data: { shop: { currencyCode: "USD" } } });
    }
    if (body.query.includes("ProvisioningMarkets")) {
      return Response.json({
        data: {
          markets: {
            nodes: [
              {
                conditions: {
                  conditionTypes: ["REGION"],
                  regionsCondition: {
                    regions: {
                      nodes: [
                        { __typename: "MarketRegionCountry", code: "US" },
                      ],
                      pageInfo: { endCursor: null, hasNextPage: false },
                    },
                  },
                },
                currencySettings: {
                  baseCurrency: { currencyCode: "USD" },
                  localCurrencies: false,
                },
                handle: "united-states",
                id: "gid://shopify/Market/106619273523",
                name: "United States",
                primary: true,
                status: "ACTIVE",
              },
            ],
            pageInfo: { endCursor: null, hasNextPage: false },
          },
        },
      });
    }
    if (body.query.includes("SearchPublishedLocales")) {
      return Response.json({
        data: {
          shopLocales: publishedLocales.map((locale) => ({
            locale,
            primary: locale === "en",
            published: true,
          })),
        },
      });
    }
    if (body.query.includes("SearchCollections")) {
      return Response.json({
        data: {
          collections: {
            nodes:
              body.variables.after === null
                ? [
                    {
                      handle: "outdoor-packs",
                      legacyResourceId: "42",
                      title: "Outdoor packs",
                      translations:
                        body.variables.locale === "fr"
                          ? [{ key: "title", value: "Sacs de randonnée" }]
                          : [],
                    },
                  ]
                : [
                    {
                      handle: "bottles",
                      legacyResourceId: "43",
                      title: "Bottles",
                      translations: [],
                    },
                  ],
            pageInfo:
              body.variables.after === null
                ? { endCursor: "collections-next", hasNextPage: true }
                : { endCursor: null, hasNextPage: false },
          },
        },
      });
    }
    return Response.json({
      data: {
        market: {
          catalogs: {
            nodes: [
              {
                id: "gid://shopify/MarketCatalog/1",
                priceList: { currency: "USD" },
                publication: null,
                status: "ACTIVE",
              },
            ],
            pageInfo: { hasNextPage: false },
          },
          conditions: {
            companyLocationsCondition: {
              applicationLevel: "SPECIFIC",
              companyLocations:
                body.variables.after === null
                  ? {
                      nodes: [{ id: "gid://shopify/CompanyLocation/1" }],
                      pageInfo: { endCursor: "next", hasNextPage: true },
                    }
                  : {
                      nodes: [{ id: "gid://shopify/CompanyLocation/2" }],
                      pageInfo: { endCursor: null, hasNextPage: false },
                    },
            },
            conditionTypes: ["COMPANY_LOCATION"],
          },
          status: "ACTIVE",
        },
      },
    });
  };
  return { calls, source: makeCommerceSearchIndexingSource(fetchApi) };
};

describe("Shopify search source composition", () => {
  it("resolves the native market ID and locale for a configured search context", async () => {
    const fixture = sourceFixture();
    const source = await Effect.runPromise(fixture.source.create(config));
    const context = source.contexts.find(
      ({ locale, country }) => locale === "en-US" && country === "US"
    );
    expect(context).toBeDefined();
    if (!context?.currency) {
      throw new Error("US storefront context is missing");
    }

    await Effect.runPromise(source.loadCategories([context.locale]));
    await expect(
      Effect.runPromise(
        source.resolveMarket({ ...context, currency: context.currency })
      )
    ).resolves.toEqual({
      baseCurrency: "USD",
      id: "106619273523",
      isMainIndex: true,
      locale: "en",
      name: "United States",
    });
    expect(
      fixture.calls.filter(({ query }) =>
        query.includes("SearchPublishedLocales")
      )
    ).toHaveLength(1);
  });

  it("keeps B2C free of company API requirements", async () => {
    const fixture = sourceFixture();
    const source = await Effect.runPromise(fixture.source.create(config));
    const categories = await Effect.runPromise(
      source.loadCategories(["fr-FR", "en-US", "en-GB"])
    );
    expect(source).not.toHaveProperty("priceGroups");
    expect(
      fixture.calls.some(({ query }) => query.includes("SearchPricingMarket"))
    ).toBeFalsy();
    expect(categories.get("fr-FR")).toEqual([
      { id: "42", key: "outdoor-packs", label: "Sacs de randonnée" },
      { id: "43", key: "bottles", label: "Bottles" },
    ]);
    expect(categories.get("en-US")).toEqual([
      { id: "42", key: "outdoor-packs", label: "Outdoor packs" },
      { id: "43", key: "bottles", label: "Bottles" },
    ]);
    expect(
      fixture.calls
        .filter(
          ({ query, variables }) =>
            query.includes("SearchCollections") && variables.locale === "en"
        )
        .map(({ variables }) => variables.after)
    ).toEqual([null, "collections-next"]);
  });

  it.each(["b2c", "b2b"])(
    "loads the requested locale on an English-only %s shop",
    async (flavor) => {
      const fixture = sourceFixture(["en"]);
      const source = await Effect.runPromise(
        (flavor === "b2b"
          ? withCompanySearchIndexing(fixture.source)
          : fixture.source
        ).create(config)
      );
      const categories = await Effect.runPromise(
        source.loadCategories(["en-US"])
      );
      expect([...categories.keys()]).toEqual(["en-US"]);
      expect(
        fixture.calls
          .filter(({ query }) => query.includes("SearchCollections"))
          .map(({ variables }) => variables.locale)
      ).toEqual(["en", "en"]);
    }
  );

  it("reports an unpublished requested locale", async () => {
    const fixture = sourceFixture(["en"]);
    const source = await Effect.runPromise(fixture.source.create(config));
    const failure = await Effect.runPromise(
      source.loadCategories(["fr-FR"]).pipe(Effect.flip)
    );
    expect(failure.message).toContain(
      "Enable and publish the Shopify locale for fr-FR"
    );
  });

  it("loads only explicitly bound pricing Markets during B2B provisioning, following membership cursors", async () => {
    const fixture = sourceFixture();
    const source = await Effect.runPromise(
      withCompanySearchIndexing(fixture.source).create(config)
    );
    expect(source).toMatchObject({
      priceGroups: [
        {
          companyLocationIds: [
            "gid://shopify/CompanyLocation/1",
            "gid://shopify/CompanyLocation/2",
          ],
          key: "gold",
        },
      ],
    });
    expect(
      fixture.calls
        .filter(({ query }) => query.includes("SearchPricingMarket"))
        .map(({ variables }) => variables)
    ).toEqual([
      { after: null, id: "gid://shopify/Market/1" },
      { after: "next", id: "gid://shopify/Market/1" },
    ]);
  });

  it("requires explicit B2B group bindings and returns a useful configuration error", async () => {
    const fixture = sourceFixture();
    const missing = Effect.succeed(
      ConfigProvider.fromUnknown({
        SHOPIFY_ADMIN_ACCESS_TOKEN: "test-token",
        SHOPIFY_STORE_DOMAIN: "demo.myshopify.com",
      })
    );
    const error = await Effect.runPromise(
      withCompanySearchIndexing(fixture.source)
        .create(missing)
        .pipe(Effect.flip)
    );
    expect(error.message).toContain("SHOPIFY_COMPANY_PURCHASING_POLICIES");
    expect(fixture.calls).toHaveLength(1);
  });
});
