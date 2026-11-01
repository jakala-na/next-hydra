import { ConfigProvider, Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
  makeCommerceSearchIndexingSource,
  withCompanySearchIndexing,
} from "./search-indexing";

const config = Effect.succeed(
  ConfigProvider.fromUnknown({
    SHOPIFY_ADMIN_ACCESS_TOKEN: "test-token",
    SHOPIFY_STORE_DOMAIN: "demo.myshopify.com",
    SHOPIFY_COMPANY_PURCHASING_POLICIES: JSON.stringify([
      {
        key: "gold-policy",
        label: "Gold",
        currency: "USD",
        locale: "en-US",
        storeKey: "default-store",
        pricingGroupKey: "gold",
        pricingMarketId: "gid://shopify/Market/1",
        pricingCatalogId: "gid://shopify/MarketCatalog/1",
      },
    ]),
  })
);
const decodeRequest = Schema.decodeUnknownSync(
  Schema.Struct({
    query: Schema.String,
    variables: Schema.Record(Schema.String, Schema.Json),
  })
);

const sourceFixture = () => {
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
    return Response.json({
      data: {
        market: {
          status: "ACTIVE",
          catalogs: {
            nodes: [
              {
                id: "gid://shopify/MarketCatalog/1",
                status: "ACTIVE",
                publication: null,
                priceList: { currency: "USD" },
              },
            ],
            pageInfo: { hasNextPage: false },
          },
          conditions: {
            conditionTypes: ["COMPANY_LOCATION"],
            companyLocationsCondition: {
              applicationLevel: "SPECIFIC",
              companyLocations:
                body.variables.after === null
                  ? {
                      nodes: [{ id: "gid://shopify/CompanyLocation/1" }],
                      pageInfo: { hasNextPage: true, endCursor: "next" },
                    }
                  : {
                      nodes: [{ id: "gid://shopify/CompanyLocation/2" }],
                      pageInfo: { hasNextPage: false, endCursor: null },
                    },
            },
          },
        },
      },
    });
  };
  return { calls, source: makeCommerceSearchIndexingSource(fetchApi) };
};

describe("Shopify search source composition", () => {
  it("keeps B2C free of company API requirements", async () => {
    const fixture = sourceFixture();
    const source = await Effect.runPromise(fixture.source.create(config));
    expect(source).not.toHaveProperty("priceGroups");
    expect(fixture.calls.map(({ query }) => query)).toEqual([
      "query SearchShopContext { shop { currencyCode } }",
    ]);
  });

  it("loads only explicitly bound pricing Markets during B2B provisioning, following membership cursors", async () => {
    const fixture = sourceFixture();
    const source = await Effect.runPromise(
      withCompanySearchIndexing(fixture.source).create(config)
    );
    expect(source).toMatchObject({
      priceGroups: [
        {
          key: "gold",
          companyLocationIds: [
            "gid://shopify/CompanyLocation/1",
            "gid://shopify/CompanyLocation/2",
          ],
        },
      ],
    });
    expect(fixture.calls.slice(1).map(({ variables }) => variables)).toEqual([
      { id: "gid://shopify/Market/1", after: null },
      { id: "gid://shopify/Market/1", after: "next" },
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
