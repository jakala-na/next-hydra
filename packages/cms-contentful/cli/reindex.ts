import { createContentWriter } from "@repo/search-algolia/content-indexer";
import type { ContentReindexOptions } from "@repo/search/content-indexing";
import { localization } from "@repo/site-config";
import { Config, ConfigProvider, Effect, Option, Redacted } from "effect";
import { z } from "zod";

import { resourceId } from "../lib/fields";
import { indexContent } from "../search/indexer";
import { maxRecordBytes } from "../search/keys";
import { contentTypes } from "../search/mappings";

export function reindexContent(
  options: ContentReindexOptions,
  provider: ConfigProvider.ConfigProvider
) {
  return Effect.gen(function* () {
    const { type, entry, dryRun } = options;
    if (type !== undefined && entry !== undefined) {
      return yield* Effect.fail(new Error("Choose either --type or --entry."));
    }
    const parsed = z.enum(contentTypes).optional().safeParse(type);
    if (!parsed.success) {
      return yield* Effect.fail(
        new Error(`Choose --type ${contentTypes.join(" or ")}.`)
      );
    }
    if (entry !== undefined && !resourceId.safeParse(entry).success) {
      return yield* Effect.fail(new Error("Invalid --entry ID."));
    }
    const locales =
      options.locales && options.locales.length > 0
        ? [...new Set(options.locales)]
        : localization.locales;
    const configured = new Set<string>(localization.locales);
    if (locales.some((locale) => !configured.has(locale))) {
      return yield* Effect.fail(
        new Error(`Choose --locale from ${localization.locales.join(", ")}.`)
      );
    }
    const budget = maxRecordBytes.safeParse(
      Option.getOrUndefined(
        yield* Config.option(Config.String("ALGOLIA_MAX_RECORD_BYTES"))
      )
    );
    if (!budget.success) {
      return yield* Effect.fail(
        new Error(
          "ALGOLIA_MAX_RECORD_BYTES must be an integer from 1 to 100000."
        )
      );
    }
    const space = yield* Config.NonEmptyString("CONTENTFUL_SPACE_ID");
    const environment = yield* Config.NonEmptyString(
      "CONTENTFUL_ENVIRONMENT"
    ).pipe(Config.withDefault("master"));
    const token = yield* Config.Redacted("CONTENTFUL_DELIVERY_TOKEN");
    const homepage = yield* Config.NonEmptyString("CMS_HOMEPAGE_SLUG").pipe(
      Config.withDefault("/")
    );
    const indexName = yield* Config.NonEmptyString(
      "ALGOLIA_CONTENT_INDEX_NAME"
    );
    const writer = dryRun
      ? undefined
      : createContentWriter(
          yield* Config.NonEmptyString("ALGOLIA_APPLICATION_ID"),
          Redacted.value(
            yield* Config.Redacted("ALGOLIA_CONTENT_WRITE_API_KEY")
          ),
          indexName,
          true
        );
    const report = yield* Effect.tryPromise({
      catch: (cause) =>
        cause instanceof Error ? cause : new Error("Content indexing failed."),
      try: async () =>
        await indexContent(
          {
            environment,
            homepage,
            locales,
            maxRecordBytes: budget.data,
            space,
            token: Redacted.value(token),
          },
          entry === undefined ? { type: parsed.data } : { entry },
          writer
        ),
    });
    return `${dryRun ? "Dry run" : "Indexed"} ${space}/${environment} [${locales.join(", ")}] → ${indexName}: ${report.upserts} upserts, ${report.deletes} deletes.`;
  }).pipe(Effect.provide(ConfigProvider.layer(provider)));
}
