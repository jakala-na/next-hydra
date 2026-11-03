import { invalidateCatalog } from "@repo/commerce-core/product/invalidation";
import { Clock, Config, Effect, Redacted, Schema } from "effect";

import { decodeCommercetoolsCatalogEvent } from "./event";

const environment = Schema.Struct({
  COMMERCETOOLS_PROJECT_KEY: Schema.NonEmptyString,
  COMMERCETOOLS_WEBHOOK_SECRET: Schema.Redacted(Schema.NonEmptyString),
});

export const handleCatalogEvent = async (
  request: Request
): Promise<Response> => {
  const status = await Effect.runPromise(
    Effect.gen(function* () {
      const config = yield* Config.schema(environment);
      const now = yield* Clock.currentTimeMillis;
      const body = yield* Effect.tryPromise(async () => await request.text());
      const decoded = decodeCommercetoolsCatalogEvent(request.headers, body, {
        now,
        projectKey: config.COMMERCETOOLS_PROJECT_KEY,
        secret: Redacted.value(config.COMMERCETOOLS_WEBHOOK_SECRET),
      });
      const { change } = decoded;
      if (change) {
        yield* Effect.sync(() => {
          invalidateCatalog(change);
        });
      }
      return decoded.status;
    }).pipe(Effect.match({ onFailure: () => 503, onSuccess: (value) => value }))
  );
  return new Response(null, { status });
};
