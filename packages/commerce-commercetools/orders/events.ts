import { Config, Effect, Redacted, Schema } from "effect";

import { commercetoolsRestClientLayer } from "../client/layers";
import { decodeCommercetoolsOrderEvent } from "./event";
import { dispatchNativeOrderEvent } from "./native-event-dispatch";

const environment = Schema.Struct({
  COMMERCETOOLS_ORDER_EVENTS_SECRET: Schema.Redacted(Schema.NonEmptyString),
  COMMERCETOOLS_PROJECT_KEY: Schema.NonEmptyString,
});
export const handleOrderEvent = async (request: Request): Promise<Response> => {
  const status = await Effect.runPromise(
    Effect.gen(function* () {
      const configuration = yield* Config.schema(environment);
      const body = yield* Effect.tryPromise({
        catch: () => "unavailable" as const,
        try: async () => await request.text(),
      });
      const event = decodeCommercetoolsOrderEvent(request.headers, body, {
        projectKey: configuration.COMMERCETOOLS_PROJECT_KEY,
        secret: Redacted.value(configuration.COMMERCETOOLS_ORDER_EVENTS_SECRET),
      });
      if (event.status === 202) {
        yield* dispatchNativeOrderEvent(event).pipe(
          Effect.provide(commercetoolsRestClientLayer)
        );
      }
      return event.status;
    }).pipe(Effect.match({ onFailure: () => 503, onSuccess: (value) => value }))
  );
  return new Response(null, { status });
};
