import { createHmac, timingSafeEqual } from "node:crypto";

import { Schema } from "effect";

const Event = Schema.Struct({
  admin_graphql_api_id: Schema.String.check(
    Schema.isPattern(/^gid:\/\/shopify\/Order\/[1-9]\d*$/u)
  ),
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
  if (headers.get("x-shopify-topic") !== "orders/create") {
    return { status: 204 as const };
  }
  const decoded = Schema.decodeOption(Schema.fromJsonString(Event))(body);
  return decoded._tag === "None"
    ? { status: 400 as const }
    : { orderId: decoded.value.admin_graphql_api_id, status: 202 as const };
};
