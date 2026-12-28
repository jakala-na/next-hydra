/* oxlint-disable unicorn/throw-new-error -- Schema.TaggedError is the Effect error-class factory. */
import { createHash, randomBytes } from "node:crypto";

import {
  PrivateDotEnvFile,
  privateDotEnvFileLayer,
} from "@repo/cli-core/private-dotenv";
import {
  contentAuthoringCommands,
  contentSetupFlags,
  setupContent,
} from "@repo/cms-core/cli";
import { loadContentProfile } from "@repo/cms-core/profile";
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
import { CliError, Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import {
  contentScopes,
  contentDeliveries,
  cmsOperationScripts,
  cmsSearchCommands,
} from "../extensions";
import { databaseConnection } from "../keys";
import { deliverImport, revalidationTarget } from "./delivery";
import {
  payloadModel,
  starterContent,
  validatePayloadProfile,
} from "./profile";

class PayloadProvisioningError extends Schema.TaggedError<PayloadProvisioningError>()(
  "PayloadProvisioningError",
  {
    message: Schema.String,
  }
) {}

const run = Effect.fn("PayloadProvisioning.run")(function* (
  command: string,
  args: string[],
  cwd: string,
  env: Record<string, string> = {}
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const code = yield* spawner.exitCode(
    ChildProcess.make(command, args, {
      cwd,
      env,
      extendEnv: true,
      stderr: "inherit",
      stdin: "inherit",
      stdout: "inherit",
    })
  );
  if (code !== 0) {
    return yield* new PayloadProvisioningError({
      message: `${command} failed with exit code ${code}`,
    });
  }
});

const provision = Effect.fn("PayloadProvisioning.provision")(function* (
  appDirectory: string,
  port: number,
  url: string,
  demo: boolean
) {
  if (port < 1024 || port > 65_535 || !/^https?:\/\//u.test(url)) {
    return yield* new PayloadProvisioningError({
      message:
        "Use an HTTP(S) application URL and database port between 1024 and 65535",
    });
  }
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const files = yield* PrivateDotEnvFile;
  const directory = path.resolve(process.cwd(), appDirectory);
  const provider = path.resolve(import.meta.dirname, "..");
  const cache = path.join(provider, ".cache");
  const dockerEnv = path.join(cache, "docker.env");
  const credentials = path.join(cache, "editorial.env");
  const applicationEnv = path.join(directory, ".env");
  yield* fs.makeDirectory(cache, { recursive: true });
  // Keep connection settings when the local database and media are recreated.
  if (!(yield* fs.exists(dockerEnv))) {
    if (yield* fs.exists(applicationEnv)) {
      return yield* new PayloadProvisioningError({
        message:
          "An application environment already exists. Use cms migrate and cms seed for an externally configured database, or choose a fresh workspace.",
      });
    }
    const password = randomBytes(24).toString("hex");
    yield* files.publish(
      {
        PAYLOAD_POSTGRES_PASSWORD: password,
        PAYLOAD_POSTGRES_PORT: String(port),
      },
      dockerEnv
    );
    yield* files.publish(
      {
        CMS_HOMEPAGE_SLUG: "home",
        DATABASE_URI: `postgresql://editor:${password}@127.0.0.1:${port}/editorial`,
        NEXT_PUBLIC_POSTHOG_HOST: "https://us.i.posthog.com",
        NEXT_PUBLIC_POSTHOG_KEY: "phc_local_development",
        NEXT_PUBLIC_WEB_URL: url,
        PAYLOAD_PUBLIC_URL: url,
        PAYLOAD_SECRET: randomBytes(32).toString("hex"),
        PAYLOAD_STORAGE: "local",
        REVALIDATION_SECRET: randomBytes(32).toString("hex"),
      },
      applicationEnv
    );
    yield* files.publish(
      {
        PAYLOAD_ADMIN_EMAIL: "editor@example.test",
        PAYLOAD_ADMIN_PASSWORD: randomBytes(24).toString("hex"),
      },
      credentials
    );
  }
  const project = `editorial-${createHash("sha256").update(provider).digest("hex").slice(0, 10)}`;
  yield* run(
    "docker",
    [
      "compose",
      "--project-name",
      project,
      "--env-file",
      dockerEnv,
      "--file",
      path.join(provider, "docker-compose.yml"),
      "up",
      "--detach",
      "--wait",
    ],
    provider
  );
  yield* run(
    process.execPath,
    [
      "--env-file",
      applicationEnv,
      path.join(provider, "node_modules/payload/bin.js"),
      "migrate",
    ],
    provider
  );
  yield* run(
    process.execPath,
    [
      "--env-file",
      applicationEnv,
      "--env-file",
      credentials,
      "--import",
      "tsx",
      cmsOperationScripts.seed ?? "scripts/seed.ts",
      ...(demo ? ["--demo"] : []),
    ],
    provider
  );
  yield* Console.log(
    `Payload is provisioned. Editorial sign-in: ${url}/cms. Credentials are in ${credentials} (mode 0600).`
  );
});

export const createCmsCommand = <E, R>(
  configProvider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>
) => {
  const appDirectoryFlag = Flag.String("app-directory").pipe(
    Flag.withDefault("../web")
  );
  const provisionCommand = Command.make(
    "provision",
    {
      appDirectory: appDirectoryFlag,
      demo: Flag.Boolean("demo").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Include demonstration content and the template announcement"
        )
      ),
      port: Flag.Int("port").pipe(Flag.withDefault(5448)),
      url: Flag.String("url").pipe(Flag.withDefault("http://localhost:3018")),
    },
    ({ appDirectory, demo, port, url }) =>
      provision(appDirectory, port, url, demo).pipe(
        Effect.provide(privateDotEnvFileLayer),
        Effect.mapError((cause) => new CliError.UserError({ cause }))
      )
  ).pipe(
    Command.withDescription(
      "Provision Docker PostgreSQL, migrate, and seed a fresh editorial database"
    )
  );

  const readEnvironment = Effect.gen(function* () {
    const environment: Record<string, string> = {};
    // Read the shared CLI provider so explicit --env-file values take
    // precedence over the local application's environment.
    for (const key of [
      "ALGOLIA_APPLICATION_ID",
      "ALGOLIA_MAX_RECORD_BYTES",
      "ALGOLIA_CONTENT_WRITE_API_KEY",
      "ALGOLIA_CONTENT_INDEX_NAME",
      "ALGOLIA_INDEX_PREFIX",
      "DATABASE_URI",
      "DATABASE_URI_UNPOOLED",
      "DATABASE_URL",
      "DATABASE_URL_UNPOOLED",
      "PAYLOAD_SECRET",
      "PAYLOAD_PUBLIC_URL",
      "PAYLOAD_STORAGE",
      "BLOB_READ_WRITE_TOKEN",
      "S3_BUCKET",
      "S3_REGION",
      "S3_ENDPOINT",
      "S3_FORCE_PATH_STYLE",
      "S3_ACCESS_KEY_ID",
      "S3_SECRET_ACCESS_KEY",
      "PAYLOAD_ADMIN_EMAIL",
      "PAYLOAD_ADMIN_PASSWORD",
      "REVALIDATION_SECRET",
    ]) {
      const value = yield* Config.option(Config.Redacted(key));
      if (Option.isSome(value)) {
        environment[key] = Redacted.value(value.value);
      }
    }

    return environment;
  });
  const applicationEnvironment = Effect.fn("Payload.applicationEnvironment")(
    function* (file: string, migrate: boolean, revalidate?: boolean) {
      const fs = yield* FileSystem.FileSystem;
      const provider = yield* configProvider;
      const explicit = yield* readEnvironment.pipe(
        Effect.provide(ConfigProvider.layer(provider))
      );
      const local = (yield* fs.exists(file))
        ? yield* readEnvironment.pipe(
            Effect.provide(
              ConfigProvider.layer(
                yield* ConfigProvider.fromDotEnv({ path: file })
              )
            )
          )
        : {};
      const connection =
        databaseConnection(explicit, migrate) ||
        databaseConnection(local, migrate);
      const target = revalidate
        ? revalidationTarget(explicit, local)
        : undefined;
      if (revalidate && !target) {
        return yield* new CliError.UserError({
          cause: undefined,
          userMessage:
            "Set DATABASE_URI or DATABASE_URL, PAYLOAD_PUBLIC_URL (HTTPS or local development) and REVALIDATION_SECRET (at least 32 characters) together in the CLI environment or the Web .env to revalidate after import.",
        });
      }
      return {
        target,
        env: {
          ...local,
          ...explicit,
          ...(connection ? { DATABASE_URI: connection } : {}),
        },
      };
    }
  );
  const claimDestination = Effect.fn("Payload.claimDestination")(function* (
    cms: import("payload").Payload,
    stateDirectory: string,
    target: string,
    modelKey: string
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const marker = path.resolve(stateDirectory, `${target}.json`);
    if (yield* fs.exists(marker)) {
      if ((yield* fs.readFileString(marker)) !== JSON.stringify(modelKey)) {
        return yield* new CliError.UserError({
          cause: undefined,
          userMessage: "This Payload destination belongs to another profile.",
        });
      }
    } else {
      for (const collection of ["pages", "media", "site-settings"] as const) {
        const { totalDocs } = yield* Effect.tryPromise({
          try: async () =>
            await cms.count({ collection, overrideAccess: true }),
          catch: (cause) => new CliError.UserError({ cause }),
        });
        if (totalDocs > 0) {
          return yield* new CliError.UserError({
            cause: undefined,
            userMessage:
              "The first Payload import requires empty pages, media and site settings. Use a fresh database without cms seed, or restore the original migration state.",
          });
        }
      }
      yield* fs.makeDirectory(stateDirectory, {
        recursive: true,
      });
      yield* fs.writeFileString(marker, JSON.stringify(modelKey), {
        flag: "wx",
      });
    }
  });
  const setup = Command.make(
    "setup",
    {
      ...contentSetupFlags,
      appDirectory: appDirectoryFlag,
      revalidate: Flag.Boolean("revalidate").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Expire published CMS reads on the running Web deployment after import"
        )
      ),
    },
    (options) =>
      Effect.scoped(
        Effect.gen(function* () {
          const model = payloadModel();
          const profile = yield* Effect.try({
            try: () => {
              const input = loadContentProfile(options.directory, model);
              validatePayloadProfile(input);
              return input;
            },
            catch: (cause) => new CliError.UserError({ cause }),
          });
          let finish: Effect.Effect<void, CliError.UserError> = Effect.void;
          yield* setupContent(
            { ...options, profile, inlinePublication: "publish" },
            model,
            (directory) =>
              Effect.gen(function* () {
                const path = yield* Path.Path;
                const { env, target } = yield* applicationEnvironment(
                  path.resolve(process.cwd(), options.appDirectory, ".env"),
                  false,
                  options.revalidate
                );
                // Import the SDK config only inside this CLI operation. Restore the environment on exit.
                yield* Effect.acquireRelease(
                  Effect.sync(() => {
                    const previous = new Map(
                      Object.keys(env).map((key) => [key, process.env[key]])
                    );
                    Object.assign(process.env, env);
                    return previous;
                  }),
                  (previous) =>
                    Effect.sync(() => {
                      for (const [key, value] of previous) {
                        if (value === undefined) {
                          Reflect.deleteProperty(process.env, key);
                        } else {
                          process.env[key] = value;
                        }
                      }
                    })
                );
                const cms = yield* Effect.acquireRelease(
                  Effect.tryPromise({
                    try: async () => {
                      const { getCms } = await import("../client");
                      return await getCms();
                    },
                    catch: () =>
                      new CliError.UserError({
                        cause: undefined,
                        userMessage:
                          "Could not initialize Payload. Check the Web environment and database.",
                      }),
                  }),
                  (client) =>
                    Effect.promise(async () => {
                      await client.destroy();
                    })
                );
                const { payloadDestination } = yield* Effect.promise(
                  async () => await import("./destination")
                );
                const { keys } = yield* Effect.promise(
                  async () => await import("../keys")
                );
                const destination = payloadDestination(
                  cms,
                  directory,
                  keys().DATABASE_URI
                );
                yield* claimDestination(
                  cms,
                  options.stateDirectory,
                  destination.target,
                  model.key
                );
                // Earlier writes can already be committed when a later step fails.
                finish = deliverImport(target, contentDeliveries);
                return destination;
              }),
            configProvider
          ).pipe(Effect.onExit(() => finish));
        })
      )
  ).pipe(
    Command.withDescription("Import a validated content profile into Payload")
  );
  const dataCommand = Command.make("data").pipe(
    Command.withSubcommands([
      ...contentAuthoringCommands(
        payloadModel,
        starterContent,
        validatePayloadProfile
      ),
      setup,
    ])
  );
  const scripts = new Map(Object.entries(cmsOperationScripts));
  const executeOperation = (
    name: string,
    appDirectory: string,
    script: string,
    args: readonly string[] = []
  ) => {
    const provider = `${import.meta.dirname}/..`;
    return Effect.gen(function* () {
      const path = yield* Path.Path;
      const fs = yield* FileSystem.FileSystem;
      const envFile = path.resolve(process.cwd(), appDirectory, ".env");
      const credentials = path.resolve(provider, ".cache/editorial.env");
      const { env: environment } = yield* applicationEnvironment(
        envFile,
        name === "migrate"
      );
      const envArgs: string[] = [];
      if (yield* fs.exists(envFile)) {
        envArgs.push("--env-file", envFile);
      }
      if (name === "seed" && (yield* fs.exists(credentials))) {
        envArgs.push("--env-file", credentials);
      }
      yield* run(
        process.execPath,
        [
          ...envArgs,
          ...(name === "migrate"
            ? [path.resolve(provider, "node_modules/payload/bin.js"), "migrate"]
            : ["--import", "tsx", script, ...args]),
        ],
        provider,
        environment
      );
    }).pipe(Effect.mapError((cause) => new CliError.UserError({ cause })));
  };
  const operation = (name: string) => {
    type OperationFlags = {
      appDirectory: typeof appDirectoryFlag;
      demo?: ReturnType<typeof Flag.Boolean>;
    };
    const flags: OperationFlags = { appDirectory: appDirectoryFlag };
    if (name === "seed") {
      flags.demo = Flag.Boolean("demo").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Include demonstration content and the template announcement"
        )
      );
    }
    return Command.make(name, flags, ({ appDirectory, demo }) =>
      executeOperation(
        name,
        appDirectory,
        scripts.get(name) ?? "scripts/seed.ts",
        demo ? ["--demo"] : []
      )
    );
  };
  return Command.make("cms", {}, () => Effect.void).pipe(
    Command.withDescription("Payload editorial administration"),
    Command.withSubcommands([
      provisionCommand,
      ...(contentScopes.length ? [] : [dataCommand]),
      operation("migrate"),
      operation("seed"),
      ...cmsSearchCommands.map((create) =>
        create((script, args, directory) =>
          executeOperation("search", directory, script, args)
        )
      ),
      ...Object.keys(cmsOperationScripts)
        .filter((name) => name !== "seed" && name !== "migrate")
        .map(operation),
    ])
  );
};
