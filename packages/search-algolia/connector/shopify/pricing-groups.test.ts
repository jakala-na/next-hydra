import vm from "node:vm";

import { describe, expect, it } from "vitest";

import { projectShopifyRecords } from "./transform";
import { shopifyTransformationSource } from "./transformation-source";

const ids = Array.from({ length: 600 }, (_, i) => i + 1);
const native = {
  objectID: "42",
  id: "99",
  handle: "excavator",
  title: "Excavator",
  inventory_available: true,
  price: 100,
  variants_min_price: 90,
  clids: [...ids, 999],
  _bp: Object.fromEntries([
    ...ids.map((id) => [`c_${id}`, { p: 70, cu: "USD" }]),
    ["c_999", { p: 85, cu: "USD" }],
  ]),
};
const context = {
  currency: "USD",
  locale: "en-US",
  shopCurrency: "USD",
  priceGroups: [
    {
      key: "gold",
      companyLocationIds: ids.map(
        (id) => `gid://shopify/CompanyLocation/${id}`
      ),
    },
    {
      key: "standard",
      companyLocationIds: ["gid://shopify/CompanyLocation/999"],
    },
  ],
};

describe("pricing-group transformer fanout", () => {
  it("indexes three variant records for two groups serving hundreds of companies, including the uploaded transformation", async () => {
    const code = await shopifyTransformationSource(context);
    const result: unknown = await vm.runInNewContext(
      `${code}; transform(record)`,
      { record: native }
    );
    expect(result).toEqual(projectShopifyRecords(native, context));
    expect(result).toMatchObject([
      {
        objectID: "42",
        price: 100,
        priceAudienceIds: ["public"],
        productCard: {
          id: "gid://shopify/Product/99",
          startingPrice: { centAmount: 9000 },
        },
      },
      {
        objectID: "42::group:gold",
        price: 70,
        priceAudienceIds: ["group:gold"],
        productCard: {
          id: "gid://shopify/Product/99",
          startingPrice: { centAmount: 7000 },
        },
      },
      {
        objectID: "42::group:standard",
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

  it("keeps object IDs stable when groups or members reorder and replaces values at the same IDs", () => {
    const before = projectShopifyRecords(native, context);
    const after = projectShopifyRecords(
      { ...native, _bp: { ...native._bp, c_999: { p: 80, cu: "USD" } } },
      { ...context, priceGroups: [...context.priceGroups].reverse() }
    );
    if (!Array.isArray(before) || !Array.isArray(after))
      throw new Error("Expected groups");
    expect(after.map((record) => record.objectID).sort()).toEqual(
      before.map((record) => record.objectID).sort()
    );
    expect(
      after.find((record) => record.objectID === "42::group:standard")?.price
    ).toBe(80);
  });

  it("uses native retail fallback only when every bound member is explicitly visible", () => {
    const result = projectShopifyRecords(
      { ...native, _bp: undefined },
      context
    );
    if (!Array.isArray(result)) throw new Error("Expected groups");
    expect(result.map((record) => record.price)).toEqual([100, 100, 100]);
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
        { ...native, _bp: { ...native._bp, c_1: { p: 71, cu: "USD" } } },
        context
      )
    ).toThrow("Inconsistent prices");
    expect(() =>
      projectShopifyRecords(
        { ...native, _bp: { ...native._bp, c_1: { p: 70, cu: "EUR" } } },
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
