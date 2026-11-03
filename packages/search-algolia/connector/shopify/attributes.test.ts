import vm from "node:vm";

import { decodeProductModel } from "@repo/commerce-core/catalog/product-model";
import { describe, expect, it } from "vitest";

import { projectShopifyRecord, projectShopifyRecords } from "./transform";
import { shopifyTransformationSource } from "./transformation-source";

const model = decodeProductModel({
  defaultLocale: "en-US",
  productTypes: [
    {
      attributes: [
        {
          key: "capacity",
          type: "number",
          required: true,
          minimum: 0,
          labels: { "en-US": "Capacity" },
        },
        {
          key: "count",
          type: "integer",
          required: false,
          labels: { "en-US": "Count" },
        },
        {
          key: "certified",
          type: "boolean",
          required: false,
          labels: { "en-US": "Certified" },
        },
        {
          key: "care",
          type: "text",
          required: false,
          labels: { "en-US": "Care" },
        },
        {
          key: "color",
          type: "enum",
          required: false,
          values: [
            {
              key: "navy",
              labels: { "en-US": "Navy", "fr-FR": "Bleu marine" },
            },
          ],
          labels: { "en-US": "Color" },
        },
        {
          key: "related",
          type: "product-reference",
          list: true,
          required: false,
          labels: { "en-US": "Related" },
        },
      ],
      description: "",
      key: "test-product",
      labels: { "en-US": "Test" },
      variantOptions: [],
    },
  ],
  schemaVersion: 1,
});
const native = {
  handle: "product",
  inventory_available: true,
  meta: {
    commerce: {
      capacity: "12.5",
      care: "Laver à froid",
      certified: "false",
      color: "navy",
      count: "2",
      productType: "test-product",
      related: '["gid://shopify/Product/55"]',
    },
  },
  objectID: "1",
  title: "Product",
  variants: [{ variantID: "2", price: 10, inventory_available: true }],
  variants_min_price: 10,
};
const context = {
  currency: "USD",
  locale: "fr-FR",
  model,
  shopCurrency: "USD",
};

describe("Shopify model-driven search attributes", () => {
  it("executes the uploaded mapper for every model type and keeps native translated text and stable enum/reference keys", async () => {
    const source = await shopifyTransformationSource();
    const result: unknown = await vm.runInNewContext(
      `${source}; transform(record, helper)`,
      {
        record: native,
        helper: {
          secrets: {
            get: (name: string) =>
              name === "CONFIGURATION" ? JSON.stringify(context) : undefined,
          },
        },
      }
    );
    expect(result).toMatchObject({
      attributeFacets: {
        capacity: [12.5],
        care: ["Laver à froid"],
        certified: [false],
        color: ["navy"],
        count: [2],
        related: ["gid://shopify/Product/55"],
      },
      productType: "test-product",
    });
  });

  it("omits company pricing from consumer projections even when the managed source contains it", () => {
    expect(
      projectShopifyRecord(
        { ...native, _bp: { c_1: { cu: "USD", p: 5 } }, clids: [1] },
        context
      )
    ).not.toHaveProperty("companyPricing");
  });

  it("aggregates product-level variant overrides without replacing false or zero with product values", () => {
    const result = projectShopifyRecord(
      {
        ...native,
        variants: [
          { meta: { commerce: { capacity: "0", certified: true } } },
          { meta: { commerce: { capacity: 9 } } },
        ],
      },
      context
    );
    expect(result).toMatchObject({
      attributeFacets: {
        capacity: [0, 9],
        certified: [true, false],
      },
    });
  });

  it.each([
    { capacity: "" },
    { capacity: -1 },
    { count: 1.5 },
    { certified: "yes" },
    { color: "Bleu marine" },
    { related: '["SKU-55"]' },
  ])(
    "rejects malformed native fields instead of inferring keys or coercing invalid values: %j",
    (invalid) => {
      expect(() =>
        projectShopifyRecord(
          {
            ...native,
            meta: { commerce: { ...native.meta.commerce, ...invalid } },
          },
          context
        )
      ).toThrow(/commerce/u);
    }
  );

  it("rejects missing required attributes and missing B2B indexing rather than silently importing incomplete data", () => {
    expect(() =>
      projectShopifyRecord(
        { ...native, meta: { commerce: { productType: "test-product" } } },
        context
      )
    ).toThrow("required commerce.capacity");
    expect(() =>
      projectShopifyRecords(native, { ...context, priceGroups: [] })
    ).toThrow("Enable B2B indexing");
  });
});
