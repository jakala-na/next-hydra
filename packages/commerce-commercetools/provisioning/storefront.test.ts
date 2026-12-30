import { createApiBuilderFromCtpClient } from "@commercetools/platform-sdk";
import { ClientBuilder } from "@commercetools/ts-client";
import { describe, it, expect } from "@effect/vitest";
import { Effect } from "effect";

import { localizedFields, missingPrice, prepareStorefront } from "./storefront";

const sales = { id: "sales", typeId: "channel" as const };
const usd = {
  channel: sales,
  value: {
    centAmount: 1010,
    currencyCode: "USD",
    type: "centPrecision" as const,
    fractionDigits: 2,
  },
};
const market = {
  storeKey: "north",
  locale: "en-CA",
  country: "CA",
  currency: "CAD",
  isDefault: true,
};
const storefronts = [
  {
    ...market,
    storeKey: "base",
    locale: "en-US",
    country: "US",
    currency: "USD",
  },
  market,
  { ...market, locale: "fr-CA" },
];
const input = {
  store: market.storeKey,
  sourceStore: "base",
  copyLocale: [],
  apply: false,
};
function fixture(staged = false) {
  const writes: unknown[] = [];
  const base = {
    key: "base",
    distributionChannels: [sales],
    supplyChannels: [{ typeId: "channel", id: "warehouse" }],
    productSelections: [
      {
        active: true,
        productSelection: { typeId: "product-selection", id: "selected" },
      },
    ],
  };
  const client = new ClientBuilder()
    .withHttpMiddleware({
      host: "https://example.test",
      enableRetry: false,
      httpClient: async (request: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(new Request(request).url);
        if (init?.method === "POST") {
          const body: unknown = await new Request(url, init).json();
          writes.push(body);
          return Response.json(body);
        }
        if (url.pathname.endsWith("/stores")) {
          return Response.json({
            results: url.searchParams.get("where")?.includes('"base"')
              ? [base]
              : [],
          });
        }
        if (url.pathname.endsWith("/product-selections/selected")) {
          return Response.json({ mode: "Individual", productCount: 2 });
        }
        if (url.pathname.endsWith("/selected/products")) {
          return Response.json({
            results: ["Embedded", "Standalone"].map((priceMode) => ({
              product: {
                obj: {
                  id: priceMode,
                  version: 3,
                  priceMode,
                  masterData: {
                    published: true,
                    hasStagedChanges: staged,
                    current: {
                      masterVariant: {
                        id: 1,
                        sku: priceMode,
                        prices: priceMode === "Embedded" ? [usd] : [],
                      },
                      variants: [],
                      categories: [],
                      name: { "en-US": "Item" },
                      slug: { "en-US": priceMode.toLowerCase() },
                    },
                  },
                },
              },
            })),
          });
        }
        if (url.pathname.endsWith("/standalone-prices")) {
          return Response.json({
            total: 1,
            results: [{ ...usd, sku: "Standalone", active: true }],
          });
        }
        return Response.json({
          version: 1,
          languages: ["en-US"],
          countries: ["US"],
          currencies: ["USD"],
        });
      },
    })
    .build();
  return {
    api: createApiBuilderFromCtpClient(client).withProjectKey({
      projectKey: "test",
    }),
    writes,
  };
}
describe("Additional demo storefronts", () => {
  it.effect(
    "plans without writes and applies one shared assortment for both locales",
    () =>
      Effect.gen(function* () {
        const { api, writes } = fixture();
        yield* prepareStorefront(api, storefronts, input);
        expect(writes).toHaveLength(0);
        yield* prepareStorefront(api, storefronts, { ...input, apply: true });
        const [project, store] = writes;
        expect(project).toHaveProperty(
          "actions",
          expect.arrayContaining([
            expect.objectContaining({ currencies: ["USD", "CAD"] }),
          ])
        );
        expect(store).toMatchObject({
          countries: [{ code: "CA" }],
          languages: ["en-CA", "fr-CA"],
          distributionChannels: [sales],
          supplyChannels: [{ id: "warehouse" }],
          productSelections: [
            { active: true, productSelection: { id: "selected" } },
          ],
        });
      })
  );
  it.effect(
    "adds a base price in the native price mode of each selected product",
    () =>
      Effect.gen(function* () {
        const { api, writes } = fixture();
        yield* prepareStorefront(api, storefronts, {
          ...input,
          apply: true,
          pricePercent: 135,
        });
        const value = { currencyCode: "CAD", centAmount: 1364 };
        expect(writes).toContainEqual(
          expect.objectContaining({ sku: "Standalone", value })
        );
        expect(writes).toContainEqual({
          version: 3,
          actions: [
            {
              action: "addPrice",
              price: { channel: sales, value },
              variantId: 1,
              staged: false,
            },
          ],
        });
      })
  );
  it.effect(
    "stops before project changes when a product has staged edits",
    () =>
      Effect.gen(function* () {
        const { api, writes } = fixture(true);
        const failure = yield* prepareStorefront(api, storefronts, {
          ...input,
          apply: true,
          pricePercent: 135,
        }).pipe(Effect.flip);
        expect(failure.message).toContain("pending changes");
        expect(writes).toHaveLength(0);
      })
  );
  it("copies missing localized fields without overwriting Canadian edits", () => {
    const fields = localizedFields(
      {
        name: { "fr-FR": "Pelle", "fr-CA": "Excavatrice" },
        slug: { "fr-FR": "pelle" },
      },
      new Map([["fr-CA", "fr-FR"]])
    );
    expect(fields).toEqual([
      { action: "changeSlug", slug: { "fr-FR": "pelle", "fr-CA": "pelle" } },
    ]);
  });
  it("rounds base prices to cents and preserves existing prices and subscriptions", () => {
    const subscription = {
      ...usd,
      recurrencePolicy: { typeId: "recurrence-policy" as const, id: "monthly" },
    };
    const convert = (prices: Parameters<typeof missingPrice>[0]) =>
      missingPrice(prices, sales.id, "USD", "CAD", 135);
    expect(convert([subscription, usd])?.value.centAmount).toBe(1364);
    expect(
      convert([usd, { ...usd, value: { ...usd.value, currencyCode: "CAD" } }])
    ).toBeUndefined();
    expect(() => convert([subscription])).toThrow(/base price/u);
  });
});
