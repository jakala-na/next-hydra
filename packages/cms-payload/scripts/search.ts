import { runMain } from "@effect/platform-node/NodeRuntime";
import { Console, Effect, Schema } from "effect";

import { SearchRequest } from "../cli/search";
import { getCms } from "../client";
import { processContentSearch } from "../lib/content-search";
import {
  cleanupContentSearch,
  reindexContentSearch,
} from "../lib/search-maintenance";

class ContentSearchError extends Schema.TaggedError<ContentSearchError>()(
  "ContentSearchError",
  { message: Schema.String }
) {}

const program = Effect.scoped(
  Effect.gen(function* () {
    const request = yield* Schema.decodeEffect(
      Schema.fromJsonString(SearchRequest)
    )(process.argv[2] ?? "");
    yield* Effect.acquireRelease(
      Effect.tryPromise({
        catch: () =>
          new ContentSearchError({
            message:
              "Could not initialize CMS Search. Check the application environment and PostgreSQL connection.",
          }),
        try: getCms,
      }),
      (cms) =>
        Effect.promise(async () => {
          await cms.destroy();
        })
    );
    const operations = {
      clear: async () => await cleanupContentSearch("clear", request),
      process: async () =>
        await processContentSearch(undefined, request.batchSize),
      prune: async () => await cleanupContentSearch("prune", request),
      reindex: async () => await reindexContentSearch(request),
    };
    const result = yield* Effect.tryPromise({
      catch: () =>
        new ContentSearchError({
          message: `CMS Search ${request.operation} failed. Pending events remain available; check scoped Content key permissions (browse, addObject, deleteObject), connectivity and worker locks, then retry.`,
        }),
      try: async () => await operations[request.operation](),
    });
    yield* Console.log(
      JSON.stringify({ operation: request.operation, ...result })
    );
  })
);

runMain(program);
