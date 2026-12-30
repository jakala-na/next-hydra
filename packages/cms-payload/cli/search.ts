import { Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import type { CmsOperationRunner, CmsSearchCommandFactory } from "./operations";

const positiveId = Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0)));
const batchSizeSchema = Schema.Int.pipe(
  Schema.check(Schema.isBetween({ minimum: 1, maximum: 1000 }))
);
export const SearchRequest = Schema.Struct({
  batchSize: batchSizeSchema,
  dryRun: Schema.Boolean,
  ids: Schema.Array(positiveId),
  operation: Schema.Literals(["reindex", "index", "status", "prune", "clear"]),
});
export type SearchRequest = typeof SearchRequest.Type;

export const createCmsSearchCommand: CmsSearchCommandFactory = <E, R>(
  run: CmsOperationRunner<E, R>
) => {
  const common = {
    appDirectory: Flag.String("app-directory").pipe(Flag.withDefault("../web")),
    batchSize: Flag.Int("batch-size").pipe(
      Flag.withSchema(batchSizeSchema),
      Flag.withDefault(100),
      Flag.withDescription("Records processed per batch (1–1000)")
    ),
  };
  const idsFlag = Flag.Int("id").pipe(
    Flag.withSchema(positiveId),
    Flag.atLeast(0),
    Flag.withDescription("Limit to a page/article ID; repeat to select several")
  );
  const dryRunFlag = Flag.Boolean("dry-run").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Report matching records without changing Search")
  );
  const execute = (request: SearchRequest, appDirectory: string) =>
    run(
      "scripts/search.ts",
      [Schema.encodeSync(Schema.fromJsonString(SearchRequest))(request)],
      appDirectory
    );

  return Command.make("search", {}, () => Effect.void).pipe(
    Command.withDescription("Maintain published CMS content in Search"),
    Command.withSubcommands([
      Command.make(
        "reindex",
        { ...common, ids: idsFlag },
        ({ appDirectory, batchSize, ids }) =>
          execute(
            { batchSize, dryRun: false, ids, operation: "reindex" },
            appDirectory
          )
      ).pipe(
        Command.withDescription(
          "Rebuild published content and remove orphan records"
        )
      ),
      Command.make("status", common, ({ appDirectory, batchSize }) =>
        execute(
          { batchSize, dryRun: false, ids: [], operation: "status" },
          appDirectory
        )
      ).pipe(
        Command.withDescription(
          "Show localized indexing counts and recent failures"
        )
      ),
      Command.make("index", common, ({ appDirectory, batchSize }) =>
        execute(
          { batchSize, dryRun: false, ids: [], operation: "index" },
          appDirectory
        )
      ).pipe(Command.withDescription("Index pending and failed records")),
      Command.make(
        "prune",
        { ...common, dryRun: dryRunFlag, ids: idsFlag },
        ({ appDirectory, batchSize, dryRun, ids }) =>
          execute({ batchSize, dryRun, ids, operation: "prune" }, appDirectory)
      ).pipe(
        Command.withDescription(
          "Remove missing, unpublished or obsolete-locale records"
        )
      ),
      Command.make(
        "clear",
        { ...common, dryRun: dryRunFlag, ids: idsFlag },
        ({ appDirectory, batchSize, dryRun, ids }) =>
          execute({ batchSize, dryRun, ids, operation: "clear" }, appDirectory)
      ).pipe(
        Command.withDescription(
          "Remove Payload-owned records without changing CMS content"
        )
      ),
    ])
  );
};
