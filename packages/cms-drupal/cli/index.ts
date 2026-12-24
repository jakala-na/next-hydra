import {
  phase,
  renderReport,
  withCommandOutput,
} from "@repo/cli-core/command-output";
import {
  RuntimeEnvironmentPublisher,
  runtimeEnvironmentPublisherLayer,
} from "@repo/cli-core/runtime-environment";
import {
  runtimeEnvironmentDestinationFlags,
  runtimeEnvironmentDestinationFromFlags,
} from "@repo/cli-core/runtime-environment-cli";
import { toUserError } from "@repo/cli-core/user-error";
import {
  contentAuthoringCommands,
  contentSetupFlags,
  setupContent,
} from "@repo/cms-core/cli";
/* oxlint-disable unicorn/throw-new-error -- Schema.TaggedError is the Effect error-class factory. */
import type { Effect as EffectType, Layer } from "effect";
import {
  Config,
  ConfigProvider,
  Console,
  Effect,
  FileSystem,
  Option,
  Path,
  Redacted,
  Schema,
} from "effect";
import { Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import {
  drupalContentModel,
  prepareDrupalContent,
} from "../content/destination";
import { getDrupalAuthUri, getDrupalGraphqlUri } from "../keys";
import { generateDrupalGraphql } from "../scripts/gql-sync";
import { drupalProvisioningReport, drupalSteps } from "./output";
import {
  drupalPublicOrigin,
  drupalRuntimeEnvironmentManifest,
  readDrupalRuntimeEnvironment,
} from "./runtime-environment";

class DrupalProvisioningError extends Schema.TaggedError<DrupalProvisioningError>()(
  "DrupalProvisioningError",
  {
    cause: Schema.Defect(),
    message: Schema.String,
  }
) {}

const generateFromConfig = Effect.gen(function* () {
  const baseUrl = yield* Config.NonEmptyString("DRUPAL_BASE_URL");
  const clientId = yield* Config.NonEmptyString("DRUPAL_VIEWER_CLIENT_ID");
  const clientSecret = yield* Config.Redacted("DRUPAL_VIEWER_CLIENT_SECRET");
  const authUri = yield* Config.option(Config.String("DRUPAL_AUTH_URI"));
  const graphqlUri = yield* Config.option(Config.String("DRUPAL_GRAPHQL_URI"));

  yield* Effect.tryPromise({
    catch: () =>
      new DrupalProvisioningError({
        cause: new Error(
          "Check the Drupal endpoint, viewer credentials, and composed GraphQL documents"
        ),
        message: "Could not generate GraphQL files for the Drupal site",
      }),
    try: async () => {
      await generateDrupalGraphql({
        authUri: getDrupalAuthUri({
          DRUPAL_AUTH_URI: Option.getOrUndefined(authUri) || undefined,
          DRUPAL_BASE_URL: baseUrl,
        }),
        clientId,
        clientSecret: Redacted.value(clientSecret),
        graphqlUri: getDrupalGraphqlUri({
          DRUPAL_BASE_URL: baseUrl,
          DRUPAL_GRAPHQL_URI: Option.getOrUndefined(graphqlUri) || undefined,
        }),
      });
    },
  });
});

const provisionDrupal = Effect.fn("DrupalProvisioning.provision")(function* (
  appDirectory: string,
  runtimeFile: string
) {
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const directory = path.resolve(process.cwd(), appDirectory);
  const exitCode = yield* spawner
    .exitCode(
      ChildProcess.make("ddev", ["install", runtimeFile], {
        cwd: directory,
        stderr: "inherit",
        stdin: "inherit",
        stdout: "inherit",
      })
    )
    .pipe(
      Effect.mapError(
        (cause) =>
          new DrupalProvisioningError({
            cause,
            message: "Could not run the Drupal DDEV installer",
          })
      )
    );

  if (exitCode !== 0) {
    return yield* new DrupalProvisioningError({
      cause: new Error(`ddev install exited with code ${exitCode}`),
      message: "The Drupal DDEV installer failed",
    });
  }

  return directory;
});

type PublisherLayer = Layer.Layer<
  RuntimeEnvironmentPublisher,
  Layer.Error<typeof runtimeEnvironmentPublisherLayer>,
  Layer.Services<typeof runtimeEnvironmentPublisherLayer>
>;

export const createCmsCommand = <E, R>(
  configProvider: EffectType.Effect<ConfigProvider.ConfigProvider, E, R>,
  publisherLayer: PublisherLayer = runtimeEnvironmentPublisherLayer
) => {
  const generate = Command.make("generate", {}, () =>
    generateFromConfig.pipe(
      Effect.provide(ConfigProvider.layer(configProvider)),
      Effect.mapError(toUserError),
      Effect.andThen(Console.log("Generated Drupal GraphQL schema and types."))
    )
  ).pipe(
    Command.withDescription(
      "Generate GraphQL files from the configured Drupal site"
    )
  );

  const provision = Command.make(
    "provision",
    {
      appDirectory: Flag.String("app-directory").pipe(
        Flag.withDescription("Directory containing the Drupal DDEV project"),
        Flag.withDefault("../drupal")
      ),
      baseUrl: Flag.String("base-url").pipe(
        Flag.withDescription(
          "Public Drupal origin published to the application; required with --store vercel because the DDEV URL is local"
        ),
        Flag.optional
      ),
      ...runtimeEnvironmentDestinationFlags(),
    },
    ({ appDirectory, baseUrl, ...destinationFlags }) =>
      withCommandOutput(
        {
          context: `Drupal · ${appDirectory}`,
          failureNote:
            "Nothing is published until Drupal installs and GraphQL generation succeeds. Rerunning provision reinstalls the DDEV site with new credentials.",
          title: "Provision CMS",
        },
        (style) =>
          Effect.scoped(
            Effect.gen(function* () {
              const destination =
                runtimeEnvironmentDestinationFromFlags(destinationFlags);
              const publicOrigin = yield* Option.match(baseUrl, {
                onNone: () =>
                  destination.destination === "vercel"
                    ? Effect.fail(
                        new DrupalProvisioningError({
                          cause: new Error(
                            "Pass --base-url with a public HTTPS origin that routes to this Drupal site"
                          ),
                          message:
                            "The DDEV site URL is not reachable from Vercel deployments",
                        })
                      )
                    : Effect.succeed(Option.none<string>()),
                onSome: (value) => {
                  const origin = drupalPublicOrigin(
                    value,
                    destination.destination
                  );
                  return origin instanceof Error
                    ? Effect.fail(
                        new DrupalProvisioningError({
                          cause: origin,
                          message: "Invalid --base-url",
                        })
                      )
                    : Effect.succeed(Option.some(origin));
                },
              });
              const publisher = yield* RuntimeEnvironmentPublisher;
              const prepared = yield* phase(
                drupalSteps.destination,
                publisher.prepare({
                  destination,
                  manifest: drupalRuntimeEnvironmentManifest,
                })
              );
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const privateDirectory = yield* fs.makeTempDirectoryScoped({
                prefix: "drupal-runtime-",
              });
              const runtimeFile = path.join(privateDirectory, "runtime.env");
              const installed = ConfigProvider.layer(
                ConfigProvider.fromDotEnv({ path: runtimeFile })
              );
              const directory = yield* phase(
                drupalSteps.install,
                provisionDrupal(appDirectory, runtimeFile)
              );
              const runtime = yield* readDrupalRuntimeEnvironment.pipe(
                Effect.provide(installed),
                Effect.mapError(
                  (cause) =>
                    new DrupalProvisioningError({
                      cause,
                      message:
                        "The Drupal installer did not write complete runtime credentials",
                    })
                )
              );
              yield* phase(
                drupalSteps.graphql,
                generateFromConfig.pipe(Effect.provide(installed))
              );
              const values = {
                ...runtime,
                DRUPAL_BASE_URL: Option.getOrElse(
                  publicOrigin,
                  () => runtime.DRUPAL_BASE_URL
                ),
              };
              const credentials = yield* phase(
                drupalSteps.publication,
                publisher.publish(prepared, values)
              );
              yield* Console.log(
                renderReport(
                  drupalProvisioningReport(
                    directory,
                    values.DRUPAL_BASE_URL,
                    credentials
                  ),
                  style
                )
              );
            })
          ).pipe(Effect.mapError(toUserError))
      )
  ).pipe(
    Command.withDescription(
      "Install Drupal, apply the selected recipes and publish runtime credentials"
    ),
    Command.provide(publisherLayer)
  );

  return Command.make("cms", {}, () => Effect.void).pipe(
    Command.withDescription("Drupal CMS administration commands"),
    Command.withSubcommands([
      provision,
      generate,
      Command.make("data").pipe(
        Command.withSubcommands([
          ...contentAuthoringCommands(drupalContentModel),
          Command.make(
            "setup",
            {
              ...contentSetupFlags,
              appDirectory: Flag.String("app-directory").pipe(
                Flag.withDefault("../drupal")
              ),
              transport: Flag.Literals("transport", ["ddev", "drush"]).pipe(
                Flag.withDefault("ddev")
              ),
            },
            (options) =>
              setupContent(
                options,
                drupalContentModel(),
                (directory) =>
                  prepareDrupalContent({
                    appDirectory: options.appDirectory,
                    directory,
                    transport: options.transport,
                  }),
                configProvider
              )
          ),
        ])
      ),
    ])
  );
};
