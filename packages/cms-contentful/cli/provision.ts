import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { phase, withCommandOutput } from "@repo/cli-core/command-output";
import {
  RuntimeEnvironmentPublisher,
  runtimeEnvironmentManifestFromSchema,
  runtimeEnvironmentPublisherLayer,
  runtimeEnvironmentReceiptDescription,
} from "@repo/cli-core/runtime-environment";
import {
  runtimeEnvironmentDestinationFlags,
  runtimeEnvironmentDestinationFromFlags,
} from "@repo/cli-core/runtime-environment-cli";
import { toUserError } from "@repo/cli-core/user-error";
import type { ContentModel } from "@repo/cms-core";
import {
  contentSetupFlags,
  setupContent,
  validateContentCommerce,
} from "@repo/cms-core/cli";
import {
  loadContentProfile,
  validateContentProfile,
} from "@repo/cms-core/profile";
import {
  Config,
  ConfigProvider,
  Console,
  Effect,
  Option,
  Redacted,
  Schema,
} from "effect";
import { Command, Flag } from "effect/cli";

import { resolveEntry } from "../lib/content";
import { fetchGraphql } from "../lib/graphql";
import { pageQuery } from "../lib/page-query";
import { starterContent } from "./content-model";
import { contentfulDestination } from "./destination";
import { syncGraphql } from "./generate";
import type { GenerateGraphql } from "./generate";
import { prepareInstallation, targetFlags, tokenConfig } from "./installation";
import { ensureModel } from "./model";

const manifest = runtimeEnvironmentManifestFromSchema(
  {
    CMS_HOMEPAGE_SLUG: Schema.String,
    CONTENTFUL_DELIVERY_TOKEN: Schema.Redacted(Schema.String),
    CONTENTFUL_ENVIRONMENT: Schema.String,
    CONTENTFUL_PREVIEW_SECRET: Schema.Redacted(Schema.String),
    CONTENTFUL_PREVIEW_TOKEN: Schema.Redacted(Schema.String),
    CONTENTFUL_SPACE_ID: Schema.String,
  },
  ["web"]
);

const flags = {
  ...runtimeEnvironmentDestinationFlags(),
  ...targetFlags,
  bindingsFile: contentSetupFlags.bindingsFile,
  commerceDirectory: contentSetupFlags.commerceDirectory,
  directory: Flag.String("directory").pipe(
    Flag.optional,
    Flag.withDescription(
      "Import this profile instead of the built-in editorial starter"
    )
  ),
  productionUrl: Flag.String("production-url").pipe(
    Flag.optional,
    Flag.withDescription("HTTPS origin for the preview URL template")
  ),
  stateDirectory: contentSetupFlags.stateDirectory.pipe(
    Flag.withDescription(
      "Reuse this private content import directory on retries"
    )
  ),
};

export function previewInstructions(value: string) {
  const origin = new URL(value);
  if (
    origin.protocol !== "https:" ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.hash ||
    origin.search
  ) {
    throw new Error("Provide the HTTPS origin of the web application.");
  }
  return `In Settings → Preview, use this URL for Landing page and Article. Replace SECRET with your URL-encoded CONTENTFUL_PREVIEW_SECRET.\n${origin.origin}/api/draft?id={entry.sys.id}&locale={locale}&secret=SECRET`;
}

async function verify(
  space: string,
  environment: string,
  locale: string,
  path: string,
  token: Redacted.Redacted,
  preview: boolean
) {
  const response = await fetchGraphql(
    { environment, space, token: Redacted.value(token) },
    pageQuery,
    { locale, path, preview },
    preview
  );
  const page = resolveEntry(response);
  if (!page || page.path !== path) {
    throw new Error(
      `No homepage at ${path} in Contentful ${preview ? "preview" : "delivery"}.`
    );
  }
}

export function provisionCommand<E, R>(
  configProvider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>,
  model: () => ContentModel,
  generate: GenerateGraphql
) {
  return Command.make("provision", flags, (options) =>
    withCommandOutput(
      {
        context: "Contentful",
        failureNote:
          "Earlier changes may remain. Keep the same state directory and confirm the target before retrying.",
        title: "Provision CMS",
      },
      () =>
        Effect.gen(function* () {
          const provider = yield* configProvider;
          const { connect, environment, space } = yield* prepareInstallation(
            options
          ).pipe(
            Effect.provideService(ConfigProvider.ConfigProvider, provider)
          );
          const settings = yield* Config.all({
            delivery: tokenConfig("CONTENTFUL_DELIVERY_TOKEN"),
            homepage: Config.NonEmptyString("CMS_HOMEPAGE_SLUG").pipe(
              Config.withDefault("/")
            ),
            preview: tokenConfig("CONTENTFUL_PREVIEW_TOKEN"),
            secret: Config.option(Config.Redacted("CONTENTFUL_PREVIEW_SECRET")),
          }).pipe(
            Effect.provideService(ConfigProvider.ConfigProvider, provider)
          );
          const { delivery, preview } = settings;
          const { stateDirectory } = options;
          const directory = Option.getOrUndefined(options.directory);
          const origin = Option.getOrUndefined(options.productionUrl);
          const secret = Option.getOrElse(settings.secret, () =>
            Redacted.make(randomBytes(32).toString("base64url"))
          );
          const installed = model();
          const locale = installed.defaultLocale;
          const { profile, instructions } = yield* Effect.try({
            catch: toUserError,
            try: () => {
              if (
                ![delivery, preview].every((key) => Redacted.value(key).trim())
              ) {
                throw new Error(
                  "Supply both Contentful delivery and preview tokens."
                );
              }
              if (Redacted.value(secret).length < 32) {
                throw new Error(
                  "Use at least 32 characters for CONTENTFUL_PREVIEW_SECRET."
                );
              }
              const content =
                directory === undefined
                  ? validateContentProfile(starterContent(installed), installed)
                  : loadContentProfile(directory, installed);
              if (
                !content.entries.some(
                  (entry) =>
                    entry.published &&
                    entry.path === settings.homepage &&
                    entry.locale === locale
                )
              ) {
                throw new Error(
                  `Expected a published homepage at ${settings.homepage} in ${locale}.`
                );
              }
              return {
                instructions: origin ? previewInstructions(origin) : undefined,
                profile: content,
              };
            },
          });
          yield* validateContentCommerce(profile, options.commerceDirectory);
          yield* Console.log(`Contentful target ${space}/${environment}`);
          const publisher = yield* RuntimeEnvironmentPublisher;
          const destination = yield* phase(
            { group: "CMS", interactive: true, title: "Check runtime output" },
            publisher.prepare({
              destination: runtimeEnvironmentDestinationFromFlags(options),
              manifest,
            })
          );
          const { appToken, client } = yield* connect;
          if (
            [delivery, preview, secret].some(
              (key) => Redacted.value(key) === Redacted.value(appToken)
            )
          ) {
            return yield* toUserError(
              new Error(
                "Keep the Contentful app access token separate from web credentials."
              )
            );
          }
          yield* phase(
            { group: "CMS", title: "Apply schema migrations" },
            Effect.tryPromise({
              catch: toUserError,
              try: async () => await ensureModel(client, locale),
            })
          );
          yield* phase(
            { group: "CMS", title: "Import editorial content" },
            setupContent(
              {
                bindingsFile: options.bindingsFile,
                commerceDirectory: options.commerceDirectory,
                directory: directory ?? ".",
                plan: false,
                profile,
                stateDirectory,
              },
              installed,
              (source) => Effect.succeed(contentfulDestination(client, source)),
              Effect.succeed(provider)
            )
          );
          yield* phase(
            { group: "CMS", title: "Verify delivery and preview queries" },
            Effect.tryPromise({
              catch: toUserError,
              try: async () => {
                // Delivery can lag behind a successful Management API publish.
                const check = async () =>
                  await Promise.all([
                    verify(
                      space,
                      environment,
                      locale,
                      settings.homepage,
                      delivery,
                      false
                    ),
                    verify(
                      space,
                      environment,
                      locale,
                      settings.homepage,
                      preview,
                      true
                    ),
                  ]);
                try {
                  await check();
                } catch {
                  await delay(2000);
                  await check();
                }
              },
            })
          );
          yield* phase(
            { group: "CMS", title: "Generate GraphQL schema and types" },
            syncGraphql(generate, space, environment, delivery)
          );
          const receipt = yield* publisher.publish(destination, {
            CMS_HOMEPAGE_SLUG: settings.homepage,
            CONTENTFUL_DELIVERY_TOKEN: delivery,
            CONTENTFUL_ENVIRONMENT: environment,
            CONTENTFUL_PREVIEW_SECRET: secret,
            CONTENTFUL_PREVIEW_TOKEN: preview,
            CONTENTFUL_SPACE_ID: space,
          });
          yield* Console.log(
            `Web runtime settings written to ${runtimeEnvironmentReceiptDescription(receipt)}`
          );
          yield* Console.log(
            instructions ??
              "Run cms preview --frontend-origin <https-origin> to prepare editor URLs."
          );
        }).pipe(
          Effect.provide(runtimeEnvironmentPublisherLayer),
          Effect.mapError(toUserError)
        )
    )
  ).pipe(
    Command.withDescription(
      "Provision an existing Contentful environment using app credentials and delivery and preview tokens"
    )
  );
}
