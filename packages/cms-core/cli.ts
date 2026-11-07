import { createHash } from "node:crypto";
import { mkdirSync, existsSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { provisionMigrationGroup } from "@repo/cli-core/provision-migrations";
import { Console, Effect, Option } from "effect";
import type { Effect as EffectType } from "effect";
import { Schema } from "effect";
import { Command, Flag, CliError } from "effect/cli";
import { FileMigrationStore } from "migrate-sdk/stores/file";

import { defaultContent } from "./default-content";
import { makeContentRegistry } from "./migrations";
import type { ContentDestination } from "./migrations";
import {
  ContentModel,
  ContentProfile,
  profileSchema,
  jsonSchema,
} from "./model";
import type { ContentModel as Model } from "./model";
import {
  loadContentProfile,
  loadCommerceReferences,
  validateCommerceReferences,
  assetPath,
} from "./profile";

const error = (cause: unknown) =>
  new CliError.UserError({
    cause: undefined,
    userMessage:
      cause instanceof Error
        ? cause.message
        : typeof cause === "object" && cause && "message" in cause
          ? String(cause.message)
          : "CMS content command failed.",
  });
const attempt = <A>(fn: () => A) => Effect.try({ try: fn, catch: error });
const outputFlag = Flag.String("output").pipe(Flag.optional);
const directoryFlag = Flag.String("directory");
const modelFlag = Flag.String("model").pipe(Flag.optional);
const print = (value: unknown, output: Option.Option<string>) =>
  attempt(() => {
    const json = JSON.stringify(value, null, 2) + "\n";
    if (Option.isSome(output)) writeFileSync(output.value, json);
    else process.stdout.write(json);
  });
export function contentAuthoringCommands(installed: () => Model) {
  return [
    Command.make("model", { output: outputFlag }, ({ output }) =>
      print(installed(), output)
    ).pipe(Command.withDescription("Export the installed CMS authoring model")),
    Command.make(
      "schema",
      { output: outputFlag, model: modelFlag },
      ({ output, model }) =>
        Effect.gen(function* () {
          const selected = yield* attempt(() =>
            Option.isSome(model)
              ? Schema.decodeUnknownSync(ContentModel)(
                  JSON.parse(readFileSync(model.value, "utf8"))
                )
              : installed()
          );
          const schema = jsonSchema(profileSchema(selected));
          // These constraints supplement the same full Effect schemas used by validate/setup.
          yield* print({ ...schema, "x-content-model": selected }, output);
        })
    ).pipe(
      Command.withDescription(
        "Export the Effect-derived content profile JSON Schema and selected model"
      )
    ),
    Command.make(
      "init",
      { directory: directoryFlag, model: modelFlag },
      ({ directory, model }) =>
        attempt(() => {
          const selected = Option.isSome(model)
            ? Schema.decodeUnknownSync(ContentModel)(
                JSON.parse(readFileSync(model.value, "utf8"))
              )
            : installed();
          const profile = defaultContent(selected);
          const files = {
            "content-model.json": profile.model,
            "assets.json": profile.assets,
            "entries.json": profile.entries,
            "navigation.json": profile.navigation,
            "announcements.json": profile.announcements,
          };
          for (const file of Object.keys(files))
            if (existsSync(resolve(directory, file)))
              throw new Error(
                "File already exists: " + resolve(directory, file)
              );
          mkdirSync(directory, { recursive: true });
          for (const [file, value] of Object.entries(files))
            writeFileSync(
              resolve(directory, file),
              JSON.stringify(value, null, 2) + "\n",
              { flag: "wx" }
            );
          return profile;
        }).pipe(
          Effect.flatMap((profile) =>
            Console.log(
              "Initialized editable CMS content: " +
                profile.entries.length +
                " entries in " +
                directory
            )
          )
        )
    ).pipe(
      Command.withDescription(
        "Write portable starter content into a new editable folder"
      )
    ),
    Command.make("validate", { directory: directoryFlag }, ({ directory }) =>
      attempt(() => loadContentProfile(directory, installed())).pipe(
        Effect.flatMap((profile) =>
          Console.log(
            "Valid CMS profile: " +
              profile.entries.length +
              " entries, " +
              profile.assets.length +
              " assets."
          )
        )
      )
    ).pipe(
      Command.withDescription(
        "Validate all content files, routes, locales and references offline"
      )
    ),
  ];
}
export const contentSetupFlags = {
  directory: directoryFlag,
  stateDirectory: Flag.String("state-directory").pipe(
    Flag.withDefault(".migrate")
  ),
  plan: Flag.Boolean("plan").pipe(
    Flag.withDefault(false),
    Flag.withDescription(
      "Traverse and validate the source; print stages without contacting the CMS"
    )
  ),
  commerceReferences: Flag.String("commerce-references").pipe(
    Flag.optional,
    Flag.withDescription(
      "JSON mapping source category keys to migrated commerce IDs"
    )
  ),
};
export const setupContent = <E, R>(
  options: {
    directory: string;
    stateDirectory: string;
    plan: boolean;
    commerceReferences: Option.Option<string>;
  },
  installed: Model,
  prepare: (
    directory: string,
    references: ReturnType<typeof loadCommerceReferences>
  ) => EffectType.Effect<ContentDestination, E, R>
) =>
  Effect.gen(function* () {
    const profile = yield* attempt(() =>
      loadContentProfile(options.directory, installed)
    );
    const references = yield* attempt(() =>
      loadCommerceReferences(Option.getOrUndefined(options.commerceReferences))
    );
    if (options.plan) {
      yield* Console.log(
        JSON.stringify(
          {
            status: "plan",
            entries: profile.entries.length,
            assets: profile.assets.length,
            stages: [
              "model",
              "assets",
              "entries",
              "content",
              "navigation",
              "announcements",
              "publication",
            ],
            commerceCategoryKeys: [
              ...new Set(
                profile.entries.flatMap((entry) =>
                  entry.type === "page"
                    ? entry.blocks.flatMap((block) =>
                        block.type === "product-collection"
                          ? [block.categoryKey]
                          : []
                      )
                    : []
                )
              ),
            ],
          },
          null,
          2
        )
      );
      return;
    }
    yield* attempt(() => validateCommerceReferences(profile, references));
    const destination = yield* prepare(resolve(options.directory), references);
    const namespace = createHash("sha256")
      .update(destination.target)
      .digest("hex");
    const assetRevision = yield* attempt(() =>
      profile.assets.map((asset) => {
        const source = assetPath(options.directory, asset.source);
        return /^https?:\/\//u.test(source)
          ? source
          : createHash("sha256").update(readFileSync(source)).digest("hex");
      })
    );
    const registry = yield* makeContentRegistry(
      profile,
      destination,
      FileMigrationStore.layer({
        directory: resolve(options.stateDirectory, namespace),
      }),
      references,
      assetRevision
    );
    const summary = yield* provisionMigrationGroup(registry, "cms-content");
    yield* Console.log(
      JSON.stringify(
        {
          status: "ready",
          runId: summary.runId,
          target: destination.target,
          entries: profile.entries.length,
          stages: summary.definitions.map((item) => ({
            id: item.definitionId,
            status: item.status,
          })),
        },
        null,
        2
      )
    );
  }).pipe(
    Effect.mapError((cause) =>
      error(
        typeof cause === "object" && cause && "failures" in cause
          ? new Error(JSON.stringify(cause.failures))
          : cause
      )
    )
  );
