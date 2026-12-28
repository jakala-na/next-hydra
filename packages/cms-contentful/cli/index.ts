import { toUserError } from "@repo/cli-core/user-error";
import {
  contentAuthoringCommands,
  contentDirectoryFlag,
  contentSetupFlags,
  setupContent,
} from "@repo/cms-core/cli";
import { Config, ConfigProvider, Console, Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { contentfulModel, starterDirectory } from "./content-model";
import { contentfulDestination } from "./destination";
import { webhookCommand } from "./gateways";
import { generateGraphql, syncGraphql } from "./generate";
import { prepareInstallation, targetFlags } from "./installation";
import { ensureModel, planModel, migrationStatus } from "./model";
import { previewInstructions, provisionCommand } from "./provision";
import { createScript } from "./scripts";
import { connectWebhooks } from "./webhooks";

export function createCmsCommand<E, R>(
  configProvider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>,
  generate = generateGraphql
) {
  const connect = (options: Parameters<typeof prepareInstallation>[0]) =>
    prepareInstallation(options).pipe(
      Effect.flatMap((installation) => installation.connect),
      Effect.map(({ client }) => client),
      Effect.provide(ConfigProvider.layer(configProvider))
    );
  const inspect =
    (read: typeof planModel | typeof migrationStatus) =>
    (options: Parameters<typeof connect>[0]) =>
      Effect.gen(function* () {
        const client = yield* connect(options);
        const report = yield* Effect.tryPromise({
          catch: toUserError,
          try: async () => await read(client, contentfulModel().defaultLocale),
        });
        yield* Console.log(JSON.stringify(report, null, 2));
      }).pipe(Effect.mapError(toUserError));
  const migrate = Command.make("migrate", targetFlags, (options) =>
    Effect.gen(function* () {
      const client = yield* connect(options);
      const applied = yield* Effect.tryPromise({
        catch: toUserError,
        try: async () =>
          await ensureModel(client, contentfulModel().defaultLocale),
      });
      yield* Console.log(
        JSON.stringify({ applied, target: client.target }, null, 2)
      );
    }).pipe(Effect.mapError(toUserError))
  ).pipe(
    Command.withDescription(
      "Apply pending Contentful schema migrations in timestamp order"
    ),
    Command.withSubcommands([
      Command.make("plan", targetFlags, inspect(planModel)).pipe(
        Command.withDescription(
          "Preview pending schema changes without writing"
        )
      ),
      Command.make("status", targetFlags, inspect(migrationStatus)).pipe(
        Command.withDescription(
          "List applied and pending migrations without evaluating scripts"
        )
      ),
      Command.make("create", { name: Argument.String("name") }, ({ name }) =>
        Effect.tryPromise({
          catch: toUserError,
          try: async () => await createScript(name),
        }).pipe(Effect.flatMap((file) => Console.log(file)))
      ).pipe(
        Command.withDescription(
          "Create a timestamped TypeScript migration offline"
        )
      ),
    ])
  );
  const setup = Command.make(
    "setup",
    {
      ...contentSetupFlags,
      directory: contentDirectoryFlag(starterDirectory),
      ...targetFlags,
      draftOnly: Flag.Boolean("draft-only").pipe(
        Flag.withDefault(false),
        Flag.withDescription("Save entries and assets without publishing them")
      ),
    },
    (options) =>
      setupContent(
        {
          ...options,
          starterDirectory,
          inlinePublication: options.draftOnly ? "draft" : "publish",
        },
        contentfulModel(),
        (directory) =>
          connect(options).pipe(
            Effect.map((client) =>
              contentfulDestination(client, directory, options.draftOnly)
            )
          ),
        configProvider
      )
  );
  const generateCommand = Command.make("generate", {}, () =>
    Effect.gen(function* () {
      const space = yield* Config.NonEmptyString("CONTENTFUL_SPACE_ID");
      const environment = yield* Config.NonEmptyString(
        "CONTENTFUL_ENVIRONMENT"
      ).pipe(Config.withDefault("master"));
      const delivery = yield* Config.Redacted("CONTENTFUL_DELIVERY_TOKEN");
      yield* syncGraphql(generate, space, environment, delivery);
      yield* Console.log("Generated Contentful GraphQL schema and types.");
    }).pipe(
      Effect.provide(ConfigProvider.layer(configProvider)),
      Effect.mapError(toUserError)
    )
  ).pipe(
    Command.withDescription(
      "Generate GraphQL files from the configured Contentful environment"
    )
  );
  const preview = Command.make(
    "preview",
    { origin: Flag.String("frontend-origin") },
    ({ origin }) =>
      Effect.try({
        catch: toUserError,
        try: () => previewInstructions(origin),
      }).pipe(Effect.flatMap((message) => Console.log(message)))
  ).pipe(
    Command.withDescription(
      "Show the HTTPS preview URL template for Contentful Settings"
    )
  );
  return Command.make("cms").pipe(
    Command.withSubcommands([
      webhookCommand(configProvider, connectWebhooks),
      provisionCommand(configProvider, contentfulModel, generate),
      generateCommand,
      migrate,
      preview,
      Command.make("data").pipe(
        Command.withSubcommands([
          ...contentAuthoringCommands(contentfulModel, starterDirectory),
          setup,
        ])
      ),
    ])
  );
}
