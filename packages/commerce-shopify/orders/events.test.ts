import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { decodeShopifyOrderEvent } from "./event";

const body = JSON.stringify({
  admin_graphql_api_id: "gid://shopify/Order/123",
  email: "untrusted@example.test",
});
const options = {
  secret: "test-signing-secret",
  shopDomain: "store.myshopify.com",
};
const headers = () =>
  new Headers({
    "x-shopify-hmac-sha256": createHmac("sha256", options.secret)
      .update(body)
      .digest("base64"),
    "x-shopify-shop-domain": options.shopDomain,
    "x-shopify-topic": "orders/create",
  });
describe("commerce-shopify order event authentication", () => {
  it("accepts a signed event only for the configured shop", () => {
    expect(decodeShopifyOrderEvent(headers(), body, options)).toEqual({
      orderId: "gid://shopify/Order/123",
      status: 202,
    });
  });

  it("acknowledges order updates without dispatching another run", () => {
    const value = headers();
    value.set("x-shopify-topic", "orders/updated");
    expect(decodeShopifyOrderEvent(value, body, options)).toEqual({
      status: 204,
    });
  });

  it("rejects tampered content and another shop", () => {
    expect(decodeShopifyOrderEvent(headers(), `${body} `, options)).toEqual({
      status: 401,
    });
    const other = headers();
    other.set("x-shopify-shop-domain", "other.myshopify.com");
    expect(decodeShopifyOrderEvent(other, body, options)).toEqual({
      status: 401,
    });
  });

  it("ignores unrelated topics", () => {
    const value = headers();
    value.set("x-shopify-topic", "products/update");
    expect(decodeShopifyOrderEvent(value, body, options)).toEqual({
      status: 204,
    });
  });
});
