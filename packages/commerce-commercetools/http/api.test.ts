import { OpenApi } from "effect/http-api";
import { describe, expect, it } from "vitest";

import { CommercetoolsCommerceHttpApi } from "./api";

describe("commercetools commerce OpenAPI", () => {
  it("documents anonymous access and the shared cart mutation paths", () => {
    const spec = OpenApi.fromApi(CommercetoolsCommerceHttpApi);
    expect(spec.paths["/cart"]?.get?.security).toContainEqual({});
    expect(Object.keys(spec.paths["/cart/items"] ?? {})).toEqual(
      expect.arrayContaining(["delete", "patch", "post"])
    );
    expect(spec.paths["/products"]?.get?.security).toContainEqual({});
  });

  it("documents the storefront route prefix", () => {
    const spec = OpenApi.fromApi(
      CommercetoolsCommerceHttpApi.prefix("/api/commerce")
    );
    expect(Object.keys(spec.paths)).toEqual([
      "/api/commerce/cart",
      "/api/commerce/cart/items",
      "/api/commerce/products",
      "/api/commerce/products/{slug}",
    ]);
  });
});
