import { Clock, Config, Effect, Redacted, Schema } from "effect";

import { commercetoolsRestClientLayer } from "../client/layers";
import { decodeConnectProxyEvent } from "../connect-proxy/events";
import { orderEventFromMessage } from "./event";
import { dispatchNativeOrderEvent } from "./native-event-dispatch";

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
        let resource:
          | { readonly id: string; readonly typeId: string }
          | undefined;
        if ("orderId" in event && event.orderId !== undefined) {
          resource = { id: event.orderId, typeId: "order" };
        } else if ("paymentId" in event && event.paymentId !== undefined) {
          resource = { id: event.paymentId, typeId: "payment" };
        }
        if (
          resource &&
          (decoded.event.resourceTypeId !== resource.typeId ||
            decoded.event.resourceId !== resource.id)
        ) {
          return 400;
        }
        if (event.status === 202) {
          yield* dispatchNativeOrderEvent(event).pipe(
            Effect.provide(commercetoolsRestClientLayer)
          );
        }
        return event.status;
      }).pipe(
        Effect.match({ onFailure: () => 503, onSuccess: (value) => value })
      )
    );
    return new Response(null, { status });
  };
