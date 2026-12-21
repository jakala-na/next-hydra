import { Config, Effect, Redacted, Schema } from "effect";

import { decodeShopifyOrderEvent } from "./event";
import { dispatchOrderEvent } from "./workflow-dispatch";

const environment = Schema.Struct({
  SHOPIFY_ORDER_WEBHOOK_SECRET: Schema.Redacted(Schema.NonEmptyString),
  SHOPIFY_STORE_DOMAIN: Schema.NonEmptyString,
});
export const handleOrderEvent = async (request: Request): Promise<Response> => {
  const status = await Effect.runPromise(
    Effect.gen(function* () {
      const configuration = yield* Config.schema(environment);
      const body = yield* Effect.tryPromise({
        catch: () => "unavailable" as const,
        try: async () => await request.text(),
      });
      const event = decodeShopifyOrderEvent(request.headers, body, {
        secret: Redacted.value(configuration.SHOPIFY_ORDER_WEBHOOK_SECRET),
        shopDomain: configuration.SHOPIFY_STORE_DOMAIN,
      });
      if ("orderId" in event && event.orderId !== undefined) {
        const { orderId, trigger } = event;
        const result = yield* Effect.tryPromise({
          catch: () => "unavailable" as const,
          try: async () => await dispatchOrderEvent(orderId, trigger),
        });
        if (result === "waitingForStart") {
          return 503;
        }
      }
      return event.status;
    }).pipe(Effect.match({ onFailure: () => 503, onSuccess: (value) => value }))
  );
  return new Response(null, { status });
};
