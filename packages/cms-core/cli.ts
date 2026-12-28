import { createHash } from "node:crypto";
import {
  copyFileSync,
  constants,
  mkdirSync,
  existsSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import path from "node:path";

import { provisionMigrationGroup } from "@repo/cli-core/provision-migrations";
import { failureMessage } from "@repo/cli-core/user-error";
import { Console, Effect, Option, Schema } from "effect";
import type { ConfigProvider, Effect as EffectType } from "effect";
import { Command, Flag, CliError } from "effect/cli";
import type { Tracking } from "migrate-sdk";
import { FileMigrationStore } from "migrate-sdk/stores/file";

import { CmsCommerceMigrations } from "./commerce";
import { defaultContent } from "./default-content";
import {
  contentMigrationNames,
  inlineContentMigrationNames,
  // oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Assembles migration definitions, not a service.
  makeContentRegistry,
} from "./migrations";
import type { ContentDestination } from "./migrations";
import { ContentModel, profileSchema, jsonSchema } from "./model";
import type { ContentModel as Model, ContentProfile } from "./model";
import {
  contentCategoryKeys,
  validateContentCategories,
  validateContentProfile,
  loadContentProfile,
  assetPath,
} from "./profile";

const decodeMessage = Schema.decodeUnknownOption(
  Schema.Struct({ message: Schema.String })
);
const decodeFailures = Schema.decodeUnknownOption(
  Schema.Struct({ failures: Schema.Unknown })
);
const error = (cause: unknown) =>
  new CliError.UserError({
    cause: undefined,
    userMessage:
      failureMessage(cause) ??
      Option.match(decodeMessage(cause), {
        onNone: () => "CMS content command failed.",
        onSome: ({ message }) => message,
      }),
  });
const attempt = <A>(fn: () => A) => Effect.try({ catch: error, try: fn });
const outputFlag = Flag.String("output").pipe(Flag.optional);
const directoryFlag = Flag.String("directory");
const modelFlag = Flag.String("model").pipe(Flag.optional);
const print = (value: unknown, output: Option.Option<string>) =>
  attempt(() => {
    const json = `${JSON.stringify(value, null, 2)}\n`;
    if (Option.isSome(output)) {
      writeFileSync(output.value, json);
    } else {
      process.stdout.write(json);
    }
  });
export function contentAuthoringCommands(
  installed: () => Model,
  starterDirectory?: string,
  validate?: (profile: ContentProfile) => void
) {
  return [
    Command.make("model", { output: outputFlag }, ({ output }) =>
      print(installed(), output)
    ).pipe(Command.withDescription("Export the installed CMS authoring model")),
    Command.make(
      "schema",
      { model: modelFlag, output: outputFlag },
      ({ output, model }) =>
        Effect.gen(function* () {
          const selected = yield* attempt(() =>
            Option.isSome(model)
              ? Schema.decodeUnknownSync(ContentModel)(
                  JSON.parse(readFileSync(model.value, "utf-8"))
                )
              : installed()
          );
          const schema = jsonSchema(
            profileSchema({
              ...selected,
              systemPublicationDate:
                installed().systemPublicationDate ??
                selected.systemPublicationDate,
            })
          );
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
                JSON.parse(readFileSync(model.value, "utf-8"))
              )
            : installed();
          const profile = starterDirectory
            ? loadContentProfile(
                starterDirectory,
                installed(),
                starterDirectory,
                selected
              )
            : defaultContent(selected);
          validate?.(profile);
          const copies = starterDirectory
            ? profile.assets
                .filter((asset) => !/^https?:\/\//u.test(asset.source))
                .map((asset) => ({
                  from: assetPath(starterDirectory, asset.source),
                  to: assetPath(directory, asset.source),
                }))
            : [];
          const files = {
            "announcements.json": profile.announcements,
            "assets.json": profile.assets,
            "content-model.json": profile.model,
            "entries.json": profile.entries,
            "navigation.json": profile.navigation,
          };
          for (const file of Object.keys(files)) {
            if (existsSync(path.resolve(directory, file))) {
              throw new Error(
                `File already exists: ${path.resolve(directory, file)}`
              );
            }
          }
          for (const { from, to } of copies) {
            const relative = path.relative(directory, to);
            if (
              relative === ".." ||
              relative.startsWith(`..${path.sep}`) ||
              path.isAbsolute(relative)
            ) {
              throw new Error(
                "Starter media must be inside the content directory."
              );
            }
            if (existsSync(to)) {
              throw new Error(
                `Cannot copy starter asset from ${from} to ${to}`
              );
            }
          }
          mkdirSync(directory, { recursive: true });
          for (const { from, to } of copies) {
            mkdirSync(path.dirname(to), { recursive: true });
            copyFileSync(from, to, constants.COPYFILE_EXCL);
          }
          for (const [file, value] of Object.entries(files)) {
            writeFileSync(
              path.resolve(directory, file),
              `${JSON.stringify(value, null, 2)}\n`,
              { flag: "wx" }
            );
          }
          return profile;
        }).pipe(
          Effect.flatMap((profile) =>
            Console.log(
              `Initialized editable CMS content: ${
                profile.entries.length
              } entries in ${directory}`
            )
          )
        )
    ).pipe(
      Command.withDescription(
        "Write portable starter content into a new editable folder"
      )
    ),
    Command.make("validate", { directory: directoryFlag }, ({ directory }) =>
      attempt(() => {
        const profile = loadContentProfile(
          directory,
          installed(),
          starterDirectory
        );
        validate?.(profile);
        return profile;
      }).pipe(
        Effect.flatMap((profile) =>
          Console.log(
            `Valid CMS profile: ${profile.entries.length} entries, ${
              profile.assets.length
            } assets.`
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
export const contentDirectoryFlag = (starterDirectory: string) =>
  directoryFlag.pipe(
    Flag.withDefault(starterDirectory),
    Flag.withDescription(
      "Content source directory. Defaults to the installed starter."
    )
  );

export const contentSetupFlags = {
  bindingsFile: Flag.String("bindings").pipe(
    Flag.optional,
    Flag.withDescription(
      "Commerce binding file when it is not bindings.json in the commerce source directory"
    )
  ),
  commerceDirectory: Flag.String("commerce-directory").pipe(
    Flag.optional,
    Flag.withDescription(
      "Commerce source profile whose category migrations pages depend on"
    )
  ),
  directory: directoryFlag,
  plan: Flag.Boolean("plan").pipe(
    Flag.withDefault(false),
    Flag.withDescription(
      "Traverse and validate the source; print migrations without contacting the CMS"
    )
  ),
  stateDirectory: Flag.String("state-directory").pipe(
    Flag.withDefault(".migrate")
  ),
};
export const validateContentCommerce = (
  profile: ContentProfile,
  directory: Option.Option<string>
) =>
  Effect.gen(function* () {
    const keys = contentCategoryKeys(profile);
    const service = Option.getOrUndefined(
      yield* Effect.serviceOption(CmsCommerceMigrations)
    );
    const commerceDirectory = Option.getOrUndefined(directory);
    let source:
      | { categoryMigrationId: string; categoryKeys: readonly string[] }
      | undefined;
    if (keys.length) {
      if (!commerceDirectory) {
        return yield* error(
          new Error(
            "Product collections need --commerce-directory pointing to the commerce source profile."
          )
        );
      }
      if (!service) {
        return yield* error(
          new Error(
            "The selected commerce provider has not installed its CMS migration contribution."
          )
        );
      }
      const commerceSource = yield* service.source(commerceDirectory);
      source = commerceSource;
      yield* attempt(() => {
        validateContentCategories(profile, commerceSource.categoryKeys);
      });
    }
    return {
      commerceDirectory,
      keys,
      prepareCommerce: service?.prepare,
      source,
    };
  });

export const setupContent = <E, R, E2, R2>(
  options: {
    directory: string;
    /** Provisioning may already have prepared a profile before creating the destination. */
    profile?: ContentProfile;
    starterDirectory?: string;
    inlinePublication?: "publish" | "draft";
    stateDirectory: string;
    plan: boolean;
    commerceDirectory: Option.Option<string>;
    bindingsFile: Option.Option<string>;
  },
  installed: Model,
  prepare: (
    directory: string
  ) => EffectType.Effect<ContentDestination<Tracking>, E, R>,
  configProvider: EffectType.Effect<ConfigProvider.ConfigProvider, E2, R2>
) =>
  Effect.gen(function* () {
    const profile = yield* attempt(() =>
      options.profile
        ? validateContentProfile(options.profile, installed)
        : loadContentProfile(
            options.directory,
            installed,
            options.starterDirectory
          )
    );
    const { commerceDirectory, keys, prepareCommerce, source } =
      yield* validateContentCommerce(profile, options.commerceDirectory);
    if (options.plan) {
      const names = options.inlinePublication
        ? inlineContentMigrationNames
        : contentMigrationNames;
      yield* Console.log(
        JSON.stringify(
          {
            assets: profile.assets.length,
            categories: keys,
            entries: profile.entries.length,
            ...(options.inlinePublication
              ? { publication: options.inlinePublication }
              : {}),
            migrations: [
              ...(source ? [source.categoryMigrationId] : []),
              ...names.map((name) => `${profile.model.key}-cms-${name}`),
            ],
            status: "plan",
          },
          null,
          2
        )
      );
      return;
    }
    const commerce =
      source && prepareCommerce && commerceDirectory
        ? yield* prepareCommerce(
            yield* configProvider,
            commerceDirectory,
            options.stateDirectory,
            Option.getOrUndefined(options.bindingsFile)
          )
        : undefined;
    const destination = yield* prepare(path.resolve(options.directory));
    const namespace = createHash("sha256")
      .update(JSON.stringify([destination.target, commerce?.target]))
      .digest("hex");
    const assetVersions = yield* attempt(() =>
      Object.fromEntries(
        profile.assets.map((asset) => {
          const assetSource = assetPath(options.directory, asset.source);
          return [
            asset.key,
            /^https?:\/\//u.test(assetSource)
              ? assetSource
              : createHash("sha256")
                  .update(readFileSync(assetSource))
                  .digest("hex"),
          ];
        })
      )
    );
    const registry = yield* makeContentRegistry(
      profile,
      destination,
      FileMigrationStore.layer({
        directory: path.resolve(options.stateDirectory, namespace),
      }),
      assetVersions,
      commerce
    );
    const summary = yield* provisionMigrationGroup(registry, "cms-content");
    yield* Console.log(
      JSON.stringify(
        {
          entries: profile.entries.length,
          migrations: summary.definitions.map((item) => ({
            id: item.definitionId,
            status: item.status,
          })),
          publicationTarget: destination.publicationTarget,
          runId: summary.runId,
          status:
            destination.inlinePublication === "draft" ? "drafted" : "ready",
          target: destination.target,
        },
        null,
        2
      )
    );
  }).pipe(
    Effect.mapError((cause) =>
      error(
        Option.match(decodeFailures(cause), {
          onNone: () => cause,
          onSome: ({ failures }) => new Error(JSON.stringify(failures)),
        })
      )
    )
  );
