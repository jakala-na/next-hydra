import { createHmac, timingSafeEqual } from "node:crypto";

import type { OrderWorkflowSignal } from "@repo/commerce-core/domain/order-lifecycle";
import { Schema } from "effect";

const Event = Schema.Struct({
  admin_graphql_api_id: Schema.String.check(
    Schema.isPattern(/^gid:\/\/shopify\/Order\/[1-9]\d*$/u)
  ),
});
const FulfillmentEvent = Schema.Struct({
  order_id: Schema.Union([
    Schema.String.check(Schema.isPattern(/^[1-9]\d*$/u)),
    Schema.Int.check(
      Schema.isGreaterThan(0),
      Schema.makeFilter(Number.isSafeInteger)
    ),
  ]),
});
export const decodeShopifyOrderEvent = (
  headers: Headers,
  body: string,
  options: { readonly secret: string; readonly shopDomain: string }
) => {
  const signature = headers.get("x-shopify-hmac-sha256");
  if (
    !signature ||
    headers.get("x-shopify-shop-domain") !== options.shopDomain
  ) {
    return { status: 401 as const };
  }
  const actual = Buffer.from(signature, "base64");
  const expected = createHmac("sha256", options.secret).update(body).digest();
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return { status: 401 as const };
  }
  const topic = headers.get("x-shopify-topic");
  if (["fulfillments/create", "fulfillments/update"].includes(topic ?? "")) {
    const fulfillment = Schema.decodeOption(
      Schema.fromJsonString(FulfillmentEvent)
    )(body);
    return fulfillment._tag === "None"
      ? { status: 400 as const }
      : {
          orderId: `gid://shopify/Order/${fulfillment.value.order_id}`,
          status: 202 as const,
          trigger: "fulfillment" as const,
        };
  }
  if (
    ![
      "orders/create",
      "orders/paid",
      "orders/fulfilled",
      "orders/partially_fulfilled",
      "orders/cancelled",
    ].includes(topic ?? "")
  ) {
    return { status: 204 as const };
  }
  let trigger: "created" | OrderWorkflowSignal = "fulfillment";
  if (topic === "orders/create") {
    trigger = "created";
  } else if (topic === "orders/paid") {
    trigger = "payment";
  } else if (topic === "orders/cancelled") {
    trigger = "cancellation";
  }
  const decoded = Schema.decodeOption(Schema.fromJsonString(Event))(body);
  return decoded._tag === "None"
    ? { status: 400 as const }
    : {
        orderId: decoded.value.admin_graphql_api_id,
        status: 202 as const,
        trigger,
      };
};
