import { runMain } from "@effect/platform-node/NodeRuntime";
import { Console, Effect, Schema } from "effect";

import { SearchRequest } from "../cli/search";
import { getCms } from "../client";
import {
  cleanupContentSearch,
  reindexContentSearch,
} from "../lib/search-maintenance";
import { indexTracked, searchStatus } from "../search/tracker";

class ContentSearchError extends Schema.TaggedError<ContentSearchError>()(
  "ContentSearchError",
  { message: Schema.String }
) {}

const program = Effect.scoped(
  Effect.gen(function* () {
    const request = yield* Schema.decodeEffect(
      Schema.fromJsonString(SearchRequest)
    )(process.argv[2] ?? "");
    const cms = yield* Effect.acquireRelease(
      Effect.tryPromise({
        catch: () =>
          new ContentSearchError({
            message:
              "Could not initialize CMS Search. Check the application environment and PostgreSQL connection.",
          }),
        try: getCms,
      }),
      (client) =>
        Effect.promise(async () => {
          await client.destroy();
        })
    );
    const operations = {
      clear: async () => await cleanupContentSearch("clear", request),
      status: async () => await searchStatus(cms),
      index: async () => await indexTracked(cms, request),
      prune: async () => await cleanupContentSearch("prune", request),
      reindex: async () => await reindexContentSearch(request),
    };
    const result = yield* Effect.tryPromise({
      catch: () =>
        new ContentSearchError({
          message: `CMS Search ${request.operation} failed. Check tracker status, connectivity and scoped Content key permissions, then retry.`,
        }),
      try: async () => await operations[request.operation](),
    });
    yield* Console.log(
      JSON.stringify({ operation: request.operation, ...result })
    );
  })
);

runMain(program);
