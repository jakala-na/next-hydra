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
const headers = (payload = body) =>
  new Headers({
    "x-shopify-hmac-sha256": createHmac("sha256", options.secret)
      .update(payload)
      .digest("base64"),
    "x-shopify-shop-domain": options.shopDomain,
    "x-shopify-topic": "orders/create",
  });
describe("commerce-shopify order event authentication", () => {
  it("accepts a signed event only for the configured shop", () => {
    expect(decodeShopifyOrderEvent(headers(), body, options)).toEqual({
      orderId: "gid://shopify/Order/123",
      status: 202,
      trigger: "created",
    });
  });

  it.each([
    ["orders/paid", "payment"],
    ["orders/fulfilled", "fulfillment"],
    ["orders/partially_fulfilled", "fulfillment"],
    ["orders/cancelled", "cancellation"],
  ])("routes signed %s changes to the %s hook", (topic, trigger) => {
    const value = headers();
    value.set("x-shopify-topic", topic);
    expect(decodeShopifyOrderEvent(value, body, options)).toEqual({
      orderId: "gid://shopify/Order/123",
      status: 202,
      trigger,
    });
  });

  it.each(["fulfillments/create", "fulfillments/update"])(
    "uses the owning Order for %s",
    (topic) => {
      const payload = JSON.stringify({
        admin_graphql_api_id: "gid://shopify/Fulfillment/999",
        order_id: 123,
      });
      const value = headers(payload);
      value.set("x-shopify-topic", topic);
      expect(decodeShopifyOrderEvent(value, payload, options)).toEqual({
        orderId: "gid://shopify/Order/123",
        status: 202,
        trigger: "fulfillment",
      });
    }
  );

  it("rejects a fulfillment without a safe owning Order ID", () => {
    const payload = JSON.stringify({ order_id: 9_007_199_254_740_992 });
    const value = headers(payload);
    value.set("x-shopify-topic", "fulfillments/update");
    expect(decodeShopifyOrderEvent(value, payload, options)).toEqual({
      status: 400,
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
