import vm from "node:vm";

import { describe, expect, it } from "vitest";

import { projectShopifyRecords } from "./transform";
import { shopifyTransformationSource } from "./transformation-source";

const ids = Array.from({ length: 600 }, (_, i) => i + 1);
const native = {
  _bp: Object.fromEntries<{ cu: string; p: number }>([
    ...ids.map((id) => [`c_${id}`, { cu: "USD", p: 70 }] as const),
    ["c_999", { cu: "USD", p: 85 }],
  ]),
  clids: [...ids, 999],
  handle: "excavator",
  inventory_available: true,
  objectID: "99",
  title: "Excavator",
  variants: [
    { inventory_available: true, price: 90, variantID: "42" },
    { inventory_available: false, price: 100, variantID: "43" },
  ],
  variants_min_price: 90,
};
const context = {
  currency: "USD",
  locale: "en-US",
  priceGroups: [
    {
      companyLocationIds: ids.map(
        (id) => `gid://shopify/CompanyLocation/${id}`
      ),
      key: "gold",
    },
    {
      companyLocationIds: ["gid://shopify/CompanyLocation/999"],
      key: "standard",
    },
  ],
  shopCurrency: "USD",
};

describe("pricing-group transformer fanout", () => {
  it("indexes three product records for two groups serving hundreds of companies, including the uploaded transformation", async () => {
    const code = await shopifyTransformationSource();
    const result: unknown = await vm.runInNewContext(
      `${code}; transform(record, helper)`,
      {
        helper: {
          secrets: {
            get: (name: string) =>
              name === "CONFIGURATION" ? JSON.stringify(context) : undefined,
          },
        },
        record: native,
      }
    );
    expect(result).toEqual(projectShopifyRecords(native, context));
    expect(result).toMatchObject([
      {
        objectID: "99",
        price: 90,
        priceAudienceIds: ["public"],
        productCard: {
          id: "gid://shopify/Product/99",
          startingPrice: { centAmount: 9000 },
        },
      },
      {
        objectID: "99::group:gold",
        price: 70,
        priceAudienceIds: ["group:gold"],
        productCard: {
          id: "gid://shopify/Product/99",
          startingPrice: { centAmount: 7000 },
        },
      },
      {
        objectID: "99::group:standard",
        price: 85,
        priceAudienceIds: ["group:standard"],
        productCard: {
          id: "gid://shopify/Product/99",
          startingPrice: { centAmount: 8500 },
        },
      },
    ]);
    expect(JSON.stringify(result)).not.toMatch(
      /companyLocationIds|companyPricing|clids|_bp|c_600/u
    );
  });

  it("keeps product and audience IDs stable when prices change", () => {
    const before = projectShopifyRecords(native, context);
    const after = projectShopifyRecords(
      { ...native, _bp: { ...native._bp, c_999: { cu: "USD", p: 80 } } },
      context
    );
    if (!Array.isArray(before) || !Array.isArray(after)) {
      throw new TypeError("Expected groups");
    }
    expect(new Set(after.map((record) => record.objectID))).toEqual(
      new Set(before.map((record) => record.objectID))
    );
    expect(
      after.find((record) => record.objectID === "99::group:standard")?.price
    ).toBe(80);
  });

  it("uses native retail fallback only when every bound member is explicitly visible", () => {
    const result = projectShopifyRecords(
      { ...native, _bp: undefined },
      context
    );
    if (!Array.isArray(result)) {
      throw new TypeError("Expected groups");
    }
    expect(result.map((record) => record.price)).toEqual([90, 90, 90]);
    expect(
      projectShopifyRecords({ ...native, clids: [] }, context)
    ).toHaveLength(1);
    expect(() =>
      projectShopifyRecords({ ...native, clids: [1, 999] }, context)
    ).toThrow("Inconsistent assortment");
  });

  it("rejects divergent per-company overrides within a group and foreign currencies rather than picking a company price", () => {
    expect(() =>
      projectShopifyRecords(
        { ...native, _bp: { ...native._bp, c_1: { cu: "USD", p: 71 } } },
        context
      )
    ).toThrow("Inconsistent prices");
    expect(() =>
      projectShopifyRecords(
        { ...native, _bp: { ...native._bp, c_1: { cu: "EUR", p: 70 } } },
        context
      )
    ).toThrow("Currency mismatch");
    expect(() =>
      projectShopifyRecords(native, {
        ...context,
        priceGroups: [...context.priceGroups, ...context.priceGroups],
      })
    ).toThrow("unique nonempty keys");
  });
});
