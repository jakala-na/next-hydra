import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { parseEnv } from "node:util";

import { note } from "@repo/cli-core/command-output";
import { routing } from "@repo/i18n/routing";
import { stringifyDocument } from "@urql/core";
import {
  Config,
  ConfigProvider,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Redacted,
  Schema,
  Terminal,
} from "effect";
import type { Effect as EffectType } from "effect";
import { Prompt } from "effect/cli";

import {
  deliveryGraphqlUrl,
  generateContentstackGraphql,
} from "../../scripts/gql-sync";
import {
  ContentstackCredentialInputError,
  ContentstackRuntimeCredentials,
} from "./model";
import { ContentstackRuntimeCredentialInput } from "./runtime-credentials";

export const runContentstackGraphqlGeneration = ({
  apiKey,
  deliveryToken,
  environment,
  host,
}: {
  apiKey: string;
  deliveryToken: string;
  environment: string;
  host: string;
}) =>
  Effect.tryPromise({
    catch: () =>
      new ContentstackCredentialInputError({
        cause: new Error(
          "Check the target stack, delivery credentials, and composed GraphQL documents"
        ),
        message:
          "Could not generate GraphQL files for the target Contentstack stack",
      }),
    try: async () => {
      await generateContentstackGraphql(
        deliveryGraphqlUrl(host, apiKey, environment),
        deliveryToken
      );
    },
  });

const decodeRuntimeFileReply = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ path: Schema.String.check(Schema.isStartingWith("/")) })
  )
);

async function requestRuntimeFile(apiKey: string, environment: string) {
  const input = createInterface({ input: process.stdin, terminal: false });
  try {
    const reply = input[Symbol.asyncIterator]().next();
    process.stdout.write(
      `\nworkspace-contentstack-v1 ${JSON.stringify({ apiKey, environment })}\n`
    );
    const { value } = await reply;
    const result = decodeRuntimeFileReply(value);
    if (Option.isNone(result)) {
      throw new Error("The trusted host did not return a credential file");
    }
    return result.value.path;
  } finally {
    input.close();
    process.stdin.pause();
  }
}

const decodePageQuery = Schema.decodeUnknownSync(
  Schema.Struct({
    data: Schema.optional(
      Schema.NullOr(
        Schema.Struct({
          all_landing_page: Schema.NullOr(
            Schema.Struct({
              items: Schema.NullOr(
                Schema.Array(
                  Schema.NullOr(
                    Schema.Struct({ url: Schema.NullOr(Schema.String) })
                  )
                )
              ),
            })
          ),
        })
      )
    ),
    errors: Schema.optional(Schema.Array(Schema.Unknown)),
  })
);

const handoffError = () =>
  new ContentstackCredentialInputError({
    cause: new Error("The private runtime credential handoff failed"),
    message:
      "Could not load credentials for the target Contentstack stack and environment",
  });

export const createContentstackRuntimeCredentialInputLayer = <E, R>(
  configProvider: EffectType.Effect<ConfigProvider.ConfigProvider, E, R>,
  usePublisherBridge = process.env.WORKSPACE_CONTENTSTACK_BRIDGE === "stdio-v1"
) =>
  Layer.effect(
    ContentstackRuntimeCredentialInput,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const terminal = yield* Terminal.Terminal;
      const deliveryTokenConfig = yield* Config.option(
        Config.Redacted("CONTENTSTACK_DELIVERY_TOKEN")
      );
      const previewTokenConfig = yield* Config.option(
        Config.Redacted("CONTENTSTACK_PREVIEW_TOKEN")
      );
      const webhookSecret = yield* Config.option(
        Config.Redacted("CONTENTSTACK_WEBHOOK_SECRET")
      ).pipe(
        Effect.map((configured) =>
          Option.getOrElse(configured, () => Redacted.make(""))
        )
      );
      const configuredDeliveryToken = deliveryTokenConfig.pipe(
        Option.filter((value) => Redacted.value(value).trim().length > 0)
      );
      const configuredPreviewToken = previewTokenConfig.pipe(
        Option.filter((value) => Redacted.value(value).trim().length > 0)
      );
      const homepageSlug = yield* Config.String("CMS_HOMEPAGE_SLUG").pipe(
        Config.withDefault("/")
      );
      const homepagePath = `/${homepageSlug.trim().replaceAll(/^\/+|\/+$/gu, "")}`;

      return ContentstackRuntimeCredentialInput.of({
        acquire: Effect.fn("ContentstackRuntimeCredentialInput.acquire")(
          function* (apiKey, environment, endpoints) {
            const credentials = (
              deliveryToken: Redacted.Redacted,
              previewToken: Redacted.Redacted
            ) =>
              new ContentstackRuntimeCredentials({
                apiKey,
                deliveryToken,
                environment,
                graphqlHost: endpoints.graphqlHost,
                graphqlPreviewHost: endpoints.graphqlPreviewHost,
                homepagePath,
                previewToken,
                region: endpoints.region,
                webhookSecret,
              });
            if (
              Option.isSome(configuredDeliveryToken) &&
              Option.isSome(configuredPreviewToken)
            ) {
              return credentials(
                configuredDeliveryToken.value,
                configuredPreviewToken.value
              );
            }

            if (
              Option.isSome(configuredDeliveryToken) ||
              Option.isSome(configuredPreviewToken)
            ) {
              return yield* new ContentstackCredentialInputError({
                cause: new Error(
                  "CONTENTSTACK_DELIVERY_TOKEN and CONTENTSTACK_PREVIEW_TOKEN must be provided together"
                ),
                message:
                  "The configured Contentstack runtime tokens are incomplete",
              });
            }

            if (usePublisherBridge) {
              const runtimeFile = yield* Effect.tryPromise({
                catch: handoffError,
                try: async () => await requestRuntimeFile(apiKey, environment),
              });
              const values = yield* fileSystem.readFileString(runtimeFile).pipe(
                Effect.mapError(handoffError),
                Effect.flatMap((content) =>
                  Effect.try({
                    catch: handoffError,
                    try: () => parseEnv(content),
                  })
                )
              );
              const deliveryToken = values.CONTENTSTACK_DELIVERY_TOKEN;
              const previewToken = values.CONTENTSTACK_PREVIEW_TOKEN;
              if (
                values.CONTENTSTACK_STACK_API_KEY !== apiKey ||
                values.CONTENTSTACK_ENVIRONMENT !== environment ||
                !deliveryToken?.startsWith("cs") ||
                !previewToken?.startsWith("cs")
              ) {
                return yield* handoffError();
              }
              return credentials(
                Redacted.make(deliveryToken),
                Redacted.make(previewToken)
              );
            }

            const prompt = (tokenType: "Delivery" | "Preview") =>
              Prompt.Password({
                message: `${tokenType} Token for ${environment}`,
                validate: (value) =>
                  value.trim().length === 0
                    ? Effect.fail(`${tokenType} Token cannot be empty`)
                    : Effect.succeed(value),
              });

            yield* note(
              `Create Delivery and Preview Tokens for ${environment} in Contentstack, then enter them below.`
            );
            const tokens = yield* Prompt.run(
              Prompt.all({
                deliveryToken: prompt("Delivery"),
                previewToken: prompt("Preview"),
              })
            ).pipe(
              Effect.provideService(FileSystem.FileSystem, fileSystem),
              Effect.provideService(Path.Path, path),
              Effect.provideService(Terminal.Terminal, terminal),
              Effect.mapError(
                (cause) =>
                  new ContentstackCredentialInputError({
                    cause,
                    message:
                      "Contentstack runtime credential entry was cancelled",
                  })
              )
            );

            return credentials(tokens.deliveryToken, tokens.previewToken);
          }
        ),
        verify: Effect.fn("ContentstackRuntimeCredentialInput.verify")(
          function* (credentials) {
            const {
              apiKey,
              deliveryToken,
              environment,
              graphqlHost,
              homepagePath: configuredHomepagePath,
            } = credentials;
            const token = Redacted.value(deliveryToken);
            yield* runContentstackGraphqlGeneration({
              apiKey,
              deliveryToken: token,
              environment,
              host: graphqlHost,
            });
            const url = deliveryGraphqlUrl(graphqlHost, apiKey, environment);
            yield* Effect.tryPromise({
              catch: () =>
                new ContentstackCredentialInputError({
                  cause: new Error("The composed PageQuery could not run"),
                  message: "Could not verify Contentstack delivery",
                }),
              try: async (signal) => {
                const { landingPageQuery } =
                  await import("../../components/pages/landing-page-query");
                const request = {
                  body: JSON.stringify({
                    query: stringifyDocument(landingPageQuery),
                    variables: {
                      locale: routing.defaultLocale.toLowerCase(),
                      url: configuredHomepagePath,
                    },
                  }),
                  headers: {
                    "Content-Type": "application/json",
                    access_token: token,
                  },
                  method: "POST",
                  redirect: "error" as const,
                  signal: AbortSignal.any([
                    signal,
                    AbortSignal.timeout(30_000),
                  ]),
                };
                const queryHomepage = async () => {
                  const response = await fetch(url, request);
                  if (!response.ok) {
                    return `Contentstack returned HTTP ${response.status} for PageQuery`;
                  }
                  const { data, errors = [] } = decodePageQuery(
                    await response.json()
                  );
                  if (errors.length > 0) {
                    return "Contentstack rejected the composed PageQuery. Generate the live schema and check the query fields and fragments";
                  }
                  const pages = data?.all_landing_page?.items ?? [];
                  return pages.some(
                    (page) => page?.url === configuredHomepagePath
                  )
                    ? null
                    : undefined;
                };
                // Delivery can lag behind publishing.
                for (let attempt = 0; attempt < 4; attempt += 1) {
                  if (attempt > 0) {
                    // oxlint-disable-next-line no-await-in-loop -- Attempts are spaced out.
                    await delay(2000, undefined, { signal });
                  }
                  // oxlint-disable-next-line no-await-in-loop -- The next attempt depends on this result.
                  const problem = await queryHomepage();
                  if (problem !== undefined) {
                    return problem;
                  }
                }
                return "PageQuery returned no published homepage in the selected environment";
              },
            }).pipe(
              Effect.flatMap((problem) =>
                problem === null
                  ? Effect.void
                  : Effect.fail(
                      new ContentstackCredentialInputError({
                        cause: new Error(problem),
                        message: "Could not verify Contentstack delivery",
                      })
                    )
              )
            );
          }
        ),
      });
    })
  ).pipe(Layer.provide(ConfigProvider.layer(configProvider)));
