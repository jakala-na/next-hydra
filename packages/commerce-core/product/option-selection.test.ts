import { describe, expect, it } from "vitest";

import {
  productSelectionQuery,
  resolveProductOptions,
  resolveProductSelection,
  writeProductSelection,
} from "./option-selection";

const product = {
  defaultVariantId: "opaque:black-small",
  options: [
    {
      key: "size",
      values: [
        { id: "value:small", key: "S" },
        { id: "value:large", key: "L" },
      ],
    },
    {
      key: "color",
      values: [
        { id: "value:black", key: "black" },
        { id: "value:blue", key: "blue" },
      ],
    },
  ],
  variants: [
    {
      id: "opaque:black-small",
      isInStock: true,
      optionValues: { color: "black", size: "S" },
    },
    {
      id: "opaque:blue-small",
      isInStock: false,
      optionValues: { color: "blue", size: "S" },
    },
    {
      id: "opaque:blue-large",
      isInStock: true,
      optionValues: { color: "blue", size: "L" },
    },
  ],
};

describe("Product option selection", () => {
  it("completes a partial option link from compatible variants", () => {
    expect(resolveProductSelection(product, { "option.size": "L" })).toEqual({
      optionValues: { color: "blue", size: "L" },
      variantId: "opaque:blue-large",
    });
  });

  it("gives an exact opaque variant precedence over conflicting option parameters", () => {
    expect(
      resolveProductSelection(product, {
        "option.color": "black",
        variant: "opaque:blue-small",
      })
    ).toEqual({
      optionValues: { color: "blue", size: "S" },
      variantId: "opaque:blue-small",
    });
  });

  it("retains a missing combination without selecting unrelated merchandise", () => {
    expect(
      resolveProductOptions(product, { color: "black", size: "L" })
    ).toEqual({ optionValues: { color: "black", size: "L" } });
  });

  it("matches opaque option-value IDs without using translated labels", () => {
    expect(
      resolveProductSelection(product, {
        option_values: "value:large,value:blue",
      }).variantId
    ).toBe("opaque:blue-large");
  });

  it.each([
    { "option.size": "Large" },
    { "option.unknown": "value" },
    { "option.size": ["S", "L"] },
    { option_values: "value:large,value:missing" },
    { option_values: "value:small,value:large" },
  ])("does not resolve invalid selection input: %j", (query) => {
    expect(resolveProductSelection(product, query)).toMatchObject({
      invalidInput: true,
    });
    expect(resolveProductSelection(product, query).variantId).toBeUndefined();
  });

  it("writes only selection parameters while preserving locale path, tracking, repeated parameters and hash", () => {
    const url = new URL(
      "https://store.example/fr-FR/products/jacket?variant=old&option_values=old&option.color=black&country=FR&tag=a&tag=b#details"
    );
    const href = writeProductSelection(
      url,
      product,
      resolveProductSelection(product, { "option.size": "L" })
    );
    const result = new URL(href, url);
    expect({
      hash: result.hash,
      path: result.pathname,
      query: productSelectionQuery(result.searchParams),
    }).toEqual({
      hash: "#details",
      path: "/fr-FR/products/jacket",
      query: {
        country: "FR",
        "option.color": "blue",
        "option.size": "L",
        tag: ["a", "b"],
      },
    });
  });
});
