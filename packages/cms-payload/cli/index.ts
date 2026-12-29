/* oxlint-disable unicorn/throw-new-error -- Schema.TaggedError is the Effect error-class factory. */
import { createHash, randomBytes } from "node:crypto";

import {
  PrivateDotEnvFile,
  privateDotEnvFileLayer,
} from "@repo/cli-core/private-dotenv";
import {
  contentAuthoringCommands,
  contentDirectoryFlag,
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
import { CliError, Command, Flag, Prompt } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { z } from "zod";

import {
  contentTenants,
  contentDeliveries,
  cmsSearchCommands,
} from "../extensions";
import { databaseConnection } from "../keys";
import { storageEnvironment, storageKeys } from "../lib/storage";
import { deliverImport, revalidationTarget } from "./delivery";
import {
  payloadModel,
  starterDirectory,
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

const providerDirectory = `${import.meta.dirname}/..`;
const userError = (userMessage: string) =>
  new CliError.UserError({ cause: undefined, userMessage });
const migrate = (env: Record<string, string>) =>
  run(
    process.execPath,
    [`${providerDirectory}/node_modules/payload/bin.js`, "migrate"],
    providerDirectory,
    env
  );

const localEnvironment = Effect.fn("Payload.localEnvironment")(function* (
  appDirectory: string,
  port: number,
  url: string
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
          "An application environment already exists. Use cms provision without --local for a configured database, or choose a fresh workspace.",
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
  const web = yield* ConfigProvider.fromDotEnv({ path: applicationEnv });
  const admin = yield* ConfigProvider.fromDotEnv({ path: credentials });
  const docker = yield* ConfigProvider.fromDotEnv({ path: dockerEnv });
  const env = yield* readEnvironment.pipe(
    Effect.provide(ConfigProvider.layer(ConfigProvider.orElse(admin, web)))
  );
  const settings = yield* Config.all({
    port: Config.String("PAYLOAD_POSTGRES_PORT"),
    password: Config.Redacted("PAYLOAD_POSTGRES_PASSWORD"),
  }).pipe(Effect.provide(ConfigProvider.layer(docker)));
  if (
    env.DATABASE_URI !==
      `postgresql://editor:${Redacted.value(settings.password)}@127.0.0.1:${settings.port}/editorial` ||
    env.PAYLOAD_STORAGE !== "local" ||
    env.PAYLOAD_PUBLIC_URL !== url ||
    String(port) !== settings.port
  ) {
    return yield* userError(
      "The local database, storage or origin differs from the generated Docker settings. Check --port, --url and Web .env."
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
  return env;
});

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
    ...storageKeys,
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
export const createCmsCommand = <E, R>(
  configProvider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>
) => {
  const appDirectoryFlag = Flag.String("app-directory").pipe(
    Flag.withDefault("../web")
  );
  const applicationEnvironment = Effect.fn("Payload.applicationEnvironment")(
    function* (file: string, useDirect: boolean, revalidate?: boolean) {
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
        databaseConnection(explicit, useDirect) ||
        databaseConnection(local, useDirect);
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
          ...storageEnvironment(explicit, local),
          ...(connection ? { DATABASE_URI: connection } : {}),
        },
      };
    }
  );

  const bootstrap = Effect.fn("Payload.bootstrap")(function* (options: {
    local: boolean;
    yes: boolean;
    appDirectory: string;
    port: Option.Option<number>;
    url: Option.Option<string>;
  }) {
    if (
      !options.local &&
      (Option.isSome(options.port) || Option.isSome(options.url))
    ) {
      return yield* userError(
        "--port and --url are Docker options. Add --local or supply the hosted settings through --env-file."
      );
    }
    const env = options.local
      ? yield* localEnvironment(
          options.appDirectory,
          Option.getOrElse(options.port, () => 5448),
          Option.getOrElse(options.url, () => "http://localhost:3018")
        ).pipe(Effect.provide(privateDotEnvFileLayer))
      : yield* readEnvironment.pipe(
          Effect.provide(ConfigProvider.layer(yield* configProvider))
        );
    const database = databaseConnection(env);
    if (
      !database ||
      !env.PAYLOAD_PUBLIC_URL ||
      !env.PAYLOAD_SECRET ||
      !env.PAYLOAD_STORAGE
    ) {
      return yield* userError(
        "Supply the database, PAYLOAD_PUBLIC_URL, PAYLOAD_SECRET and PAYLOAD_STORAGE in the CLI environment or use --local for Docker."
      );
    }
    const email = env.PAYLOAD_ADMIN_EMAIL;
    const password = env.PAYLOAD_ADMIN_PASSWORD;
    if (!email || !z.string().email().safeParse(email).success || !password) {
      return yield* userError(
        "Provide a valid PAYLOAD_ADMIN_EMAIL and PAYLOAD_ADMIN_PASSWORD in the private bootstrap environment."
      );
    }
    const direct = options.local
      ? database
      : (databaseConnection(env, true) ?? database);
    if (!options.local) {
      const targets = new Set<string>();
      for (const connection of [database, direct]) {
        const url = URL.parse(connection);
        if (
          !url?.hostname ||
          !["postgres:", "postgresql:"].includes(url.protocol)
        ) {
          return yield* userError(
            "Provide a PostgreSQL URL for the database and migration connection."
          );
        }
        targets.add(url.host + url.pathname);
      }
      yield* Console.log(
        `Payload database and migration targets: ${[...targets].join(", ")}`
      );
      if (!options.yes) {
        const confirmed = yield* Prompt.run(
          Prompt.Confirm({
            message: "Apply migrations and install Payload on this target?",
            initial: false,
          })
        ).pipe(
          Effect.mapError(() =>
            userError(
              "Could not confirm provisioning. Use --yes for unattended installation."
            )
          )
        );
        if (!confirmed) {
          return yield* userError("Payload provisioning cancelled.");
        }
      }
    }
    yield* migrate({ ...env, DATABASE_URI: direct });
    return {
      env: { ...env, DATABASE_URI: database },
      admin: { email, password },
      target: undefined,
    };
  });
  const claimDestination = Effect.fn("Payload.claimDestination")(function* (
    cms: import("payload").Payload,
    stateDirectory: string,
    target: string,
    modelKey: string,
    tenant: number | undefined,
    admin?: { email: string; password: string }
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const marker = path.resolve(stateDirectory, `${target}.json`);
    if (yield* fs.exists(marker)) {
      if (admin) {
        return yield* userError(
          "This destination already has migration state. Use cms data setup for updates or a new state directory for a recreated database."
        );
      }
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
            await cms.count({
              collection,
              overrideAccess: true,
              where: tenant === undefined ? {} : { tenant: { equals: tenant } },
            }),
          catch: (cause) => new CliError.UserError({ cause }),
        });
        if (totalDocs > 0) {
          return yield* new CliError.UserError({
            cause: undefined,
            userMessage:
              "The first Payload import requires empty pages, media and site settings. Use a fresh database or restore the original migration state.",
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
    if (admin) {
      const { APIError, ValidationError } = yield* Effect.promise(
        async () => await import("payload")
      );
      yield* Effect.tryPromise({
        try: async () =>
          await cms.create({
            collection: "users",
            overrideAccess: true,
            data: { ...admin, role: "admin" },
          }),
        catch: (cause) => {
          // Database driver messages may contain the complete user insert.
          let detail = "Check the database logs for the failed user insert.";
          if (cause instanceof ValidationError) {
            detail = cause.data.errors
              .map((field) => `${field.path}: ${field.message}`)
              .join("; ");
          } else if (cause instanceof APIError && cause.isPublic) {
            detail = cause.message;
          }
          return userError(
            `Could not create the initial Payload administrator. ${detail}`
          );
        },
      });
    }
  });

  const openCms = Effect.fn("Payload.openCms")(function* (
    env: Record<string, string>
  ) {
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
    return yield* Effect.acquireRelease(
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
  });
  const [tenants] = contentTenants;
  const sourceFlags = {
    appDirectory: appDirectoryFlag,
    stateDirectory: contentSetupFlags.stateDirectory,
    directory: contentDirectoryFlag(starterDirectory),
    ...(tenants
      ? {}
      : {
          commerceDirectory: contentSetupFlags.commerceDirectory,
          bindingsFile: contentSetupFlags.bindingsFile,
        }),
  };
  const dataFlags = {
    ...sourceFlags,
    plan: contentSetupFlags.plan,
    revalidate: Flag.Boolean("revalidate").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Expire published CMS reads on the running Web deployment after import"
      )
    ),
  };
  const provisionFlags = {
    ...sourceFlags,
    yes: Flag.Boolean("yes").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Skip confirmation of the hosted database target")
    ),
    local: Flag.Boolean("local").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Start local Docker PostgreSQL and generate private Web and administrator settings"
      )
    ),
    port: Flag.Int("port").pipe(
      Flag.optional,
      Flag.withDescription("Local PostgreSQL port (default 5448)")
    ),
    url: Flag.String("url").pipe(
      Flag.optional,
      Flag.withDescription("Local Web origin (default http://localhost:3018)")
    ),
  };
  type Install = Command.Command.Config.Infer<typeof provisionFlags>;
  type Setup = Command.Command.Config.Infer<typeof dataFlags>;
  const importContent = (options: Setup, install?: Install, brand?: string) =>
    Effect.scoped(
      Effect.gen(function* () {
        const model = payloadModel();
        const path = yield* Path.Path;
        const source = yield* Effect.try({
          try: () => {
            const input = loadContentProfile(
              options.directory,
              model,
              starterDirectory
            );
            validatePayloadProfile(input);
            return input;
          },
          catch: (cause) => new CliError.UserError({ cause }),
        });
        // The offline plan never opens a connection. Installation shares one
        // database migration and one Payload instance across all destinations.
        const connect = yield* Effect.cached(
          Effect.gen(function* () {
            const { env, target, admin } = install
              ? yield* bootstrap(install)
              : {
                  ...(yield* applicationEnvironment(
                    path.resolve(process.cwd(), options.appDirectory, ".env"),
                    false,
                    options.revalidate
                  )),
                  admin: undefined,
                };
            if (!env.DATABASE_URI) {
              return yield* userError(
                "Supply DATABASE_URI or DATABASE_URL to import content."
              );
            }
            const cms = yield* openCms(env);
            if (admin) {
              const users = yield* Effect.tryPromise({
                try: async () =>
                  await cms.count({
                    collection: "users",
                    overrideAccess: true,
                  }),
                catch: (cause) => new CliError.UserError({ cause }),
              });
              if (users.totalDocs) {
                return yield* userError(
                  "Payload already has users. Use cms migrate or cms data setup for an existing installation."
                );
              }
            }
            return {
              cms,
              database: env.DATABASE_URI,
              admin,
              target,
            };
          })
        );
        const sites = tenants && install ? tenants.starters : [brand];
        let finish: Effect.Effect<void, CliError.UserError> = Effect.void;
        yield* Effect.forEach(
          sites,
          (slug, index) =>
            Effect.gen(function* () {
              if (tenants && !slug) {
                return yield* userError(
                  "Choose a registered destination with --brand <slug>."
                );
              }
              if (slug) {
                yield* Console.log(`Payload brand: ${slug}`);
              }
              const profile =
                tenants &&
                slug &&
                path.resolve(options.directory) ===
                  path.resolve(starterDirectory)
                  ? tenants.starter(source, slug)
                  : source;
              yield* setupContent(
                {
                  ...options,
                  commerceDirectory: options.commerceDirectory ?? Option.none(),
                  bindingsFile: options.bindingsFile ?? Option.none(),
                  profile,
                  inlinePublication: "publish",
                },
                model,
                (directory) =>
                  Effect.gen(function* () {
                    const { cms, database, admin, target } = yield* connect;
                    const tenant =
                      tenants && slug
                        ? yield* Effect.tryPromise({
                            try: async () =>
                              await tenants.resolve(
                                cms,
                                slug,
                                Boolean(install)
                              ),
                            catch: (cause) => new CliError.UserError({ cause }),
                          })
                        : undefined;
                    if (tenant === null) {
                      return yield* userError(
                        `Unknown brand "${slug}". Use a registered brand slug with --brand.`
                      );
                    }
                    const { payloadDestination } = yield* Effect.promise(
                      async () => await import("./destination")
                    );
                    const destination = payloadDestination(
                      cms,
                      directory,
                      database,
                      tenant
                    );
                    yield* claimDestination(
                      cms,
                      options.stateDirectory,
                      destination.target,
                      profile.model.key,
                      tenant,
                      index === 0 ? admin : undefined
                    );
                    finish = deliverImport(target, contentDeliveries);
                    return destination;
                  }),
                configProvider
              );
            }),
          { discard: true }
        ).pipe(Effect.onExit(() => finish));
      })
    );
  const provisionCommand = Command.make(
    "provision",
    provisionFlags,
    (options) =>
      Effect.gen(function* () {
        yield* importContent(
          { ...options, revalidate: false, plan: false },
          options
        );
        yield* Console.log(
          options.local
            ? "Payload is provisioned. Sign in at /cms with packages/cms-payload/.cache/editorial.env (mode 0600)."
            : "Payload is provisioned. Sign in at /cms with the bootstrap administrator."
        );
      }).pipe(
        Effect.mapError((cause) =>
          cause instanceof CliError.UserError
            ? cause
            : new CliError.UserError({ cause })
        )
      )
  ).pipe(
    Command.withDescription(
      "Install a fresh configured Payload site, or use --local to start Docker"
    )
  );
  const setup = (
    tenants
      ? Command.make(
          "setup",
          {
            ...dataFlags,
            brand: Flag.String("brand").pipe(
              Flag.withDescription("Destination brand slug")
            ),
          },
          (options) => importContent(options, undefined, options.brand)
        )
      : Command.make("setup", dataFlags, (options) => importContent(options))
  ).pipe(
    Command.withDescription("Import a validated content profile into Payload")
  );
  const dataCommand = Command.make("data").pipe(
    Command.withSubcommands([
      ...contentAuthoringCommands(
        payloadModel,
        starterDirectory,
        validatePayloadProfile
      ),
      setup,
    ])
  );
  const executeOperation = (
    appDirectory: string,
    script?: string,
    args: readonly string[] = []
  ) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const { env } = yield* applicationEnvironment(
        path.resolve(process.cwd(), appDirectory, ".env"),
        !script
      );
      return yield* script
        ? run(
            process.execPath,
            ["--import", "tsx", script, ...args],
            providerDirectory,
            env
          )
        : migrate(env);
    }).pipe(Effect.mapError((cause) => new CliError.UserError({ cause })));
  return Command.make("cms", {}, () => Effect.void).pipe(
    Command.withDescription("Payload editorial administration"),
    Command.withSubcommands([
      provisionCommand,
      dataCommand,
      Command.make(
        "migrate",
        { appDirectory: appDirectoryFlag },
        ({ appDirectory }) => executeOperation(appDirectory)
      ).pipe(
        Command.withDescription(
          "Apply pending database migrations without importing content"
        )
      ),
      ...cmsSearchCommands.map((create) =>
        create((script, args, directory) =>
          executeOperation(directory, script, args)
        )
      ),
    ])
  );
};
