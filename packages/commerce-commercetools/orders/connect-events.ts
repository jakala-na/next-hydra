import { Clock, Config, Effect, Redacted, Schema } from "effect";

import { decodeConnectProxyEvent } from "../connect-proxy/events";
import { orderEventFromMessage } from "./event";
import { dispatchOrderEvent } from "./workflow-dispatch";

const environment = Schema.Struct({
  COMMERCETOOLS_PROJECT_KEY: Schema.NonEmptyString,
  COMMERCETOOLS_WEBHOOK_SECRET: Schema.Redacted(Schema.NonEmptyString),
});

/** Connect is an optional event source; other configured sources retain their own receiver. */
export const withConnectOrderEvents =
  (next: (request: Request) => Promise<Response>) =>
  async (request: Request): Promise<Response> => {
    if (
      !["x-webhook-source", "x-webhook-signature", "x-webhook-timestamp"].some(
        (header) => request.headers.has(header)
      )
    ) {
      return await next(request);
    }
    const status = await Effect.runPromise(
      Effect.gen(function* () {
        const configuration = yield* Config.schema(environment);
        const now = yield* Clock.currentTimeMillis;
        const body = yield* Effect.tryPromise({
          catch: () => "unavailable" as const,
          try: async () => await request.text(),
        });
        const decoded = decodeConnectProxyEvent(request.headers, body, {
          now,
          projectKey: configuration.COMMERCETOOLS_PROJECT_KEY,
          secret: Redacted.value(configuration.COMMERCETOOLS_WEBHOOK_SECRET),
        });
        if (!("event" in decoded) || decoded.event === undefined) {
          return decoded.status;
        }
        const event = orderEventFromMessage(
          decoded.event.data,
          configuration.COMMERCETOOLS_PROJECT_KEY
        );
        if ("orderId" in event && event.orderId !== undefined) {
          if (
            decoded.event.resourceTypeId !== "order" ||
            decoded.event.resourceId !== event.orderId
          ) {
            return 400;
          }
          const { orderId } = event;
          yield* Effect.tryPromise({
            catch: () => "unavailable" as const,
            try: async () => {
              await dispatchOrderEvent(orderId);
            },
          });
        }
        return event.status;
      }).pipe(
        Effect.match({ onFailure: () => 503, onSuccess: (value) => value })
      )
    );
    return new Response(null, { status });
  };
