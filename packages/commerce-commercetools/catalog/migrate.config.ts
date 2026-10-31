import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

import { createApiBuilderFromCtpClient } from "@commercetools/platform-sdk";
import { ClientBuilder } from "@commercetools/ts-client";
import { loadCatalogSources } from "@repo/commerce-core/catalog/files";
import { Effect, Schema } from "effect";
import { DestinationError } from "migrate-sdk";
import { defineMigrationCliConfig } from "migrate-sdk/cli";
import { FileMigrationStore } from "migrate-sdk/stores/file";

// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- This Migrate configuration is the import tool composition root.
import { makeCatalogDestination } from "./destination";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Registry assembly belongs to the import composition root.
import { makeCatalogRegistry } from "./migrations";

const environmentFile = new URL(".env", import.meta.url);
if (existsSync(environmentFile)) {
  loadEnvFile(fileURLToPath(environmentFile));
}

const Environment = Schema.Struct({
  COMMERCETOOLS_CATALOG_DISTRIBUTION_CHANNEL_ID: Schema.NonEmptyString,
  COMMERCETOOLS_CATALOG_SUPPLY_CHANNEL_ID: Schema.NonEmptyString,
  COMMERCETOOLS_CATALOG_STORE_KEY: Schema.NonEmptyString,
  COMMERCETOOLS_CLIENT_ID: Schema.NonEmptyString,
  COMMERCETOOLS_CLIENT_SECRET: Schema.NonEmptyString,
  COMMERCETOOLS_PROJECT_KEY: Schema.NonEmptyString,
  COMMERCETOOLS_REGION: Schema.String.check(
    Schema.isPattern(/^[a-z0-9-]+\.(?:gcp|aws)$/u)
  ),
  COMMERCETOOLS_SCOPE: Schema.NonEmptyString,
});
// Caching the lazy credential boundary lets plan/list operate without credentials.
export const catalogClient = Effect.runSync(
  Effect.cached(
    Schema.decodeUnknownEffect(Environment)(process.env).pipe(
      Effect.mapError(
        () =>
          new DestinationError({
            message:
              "Configure Commercetools catalog credentials and Store key in catalog/.env",
          })
      ),
      Effect.map((environment) => {
        const connection = new ClientBuilder()
          .withProjectKey(environment.COMMERCETOOLS_PROJECT_KEY)
          .withClientCredentialsFlow({
            credentials: {
              clientId: environment.COMMERCETOOLS_CLIENT_ID,
              clientSecret: environment.COMMERCETOOLS_CLIENT_SECRET,
            },
            host: `https://auth.${environment.COMMERCETOOLS_REGION}.commercetools.com`,
            httpClient: fetch,
            projectKey: environment.COMMERCETOOLS_PROJECT_KEY,
            scopes: environment.COMMERCETOOLS_SCOPE.split(" "),
          })
          .withHttpMiddleware({
            enableRetry: false,
            host: `https://api.${environment.COMMERCETOOLS_REGION}.commercetools.com`,
            httpClient: fetch,
          })
          .build();
        return {
          apiRoot: createApiBuilderFromCtpClient(connection).withProjectKey({
            projectKey: environment.COMMERCETOOLS_PROJECT_KEY,
          }),
          storeKey: environment.COMMERCETOOLS_CATALOG_STORE_KEY,
          distributionChannelId:
            environment.COMMERCETOOLS_CATALOG_DISTRIBUTION_CHANNEL_ID,
          supplyChannelId: environment.COMMERCETOOLS_CATALOG_SUPPLY_CHANNEL_ID,
        };
      })
    )
  )
);
const target = createHash("sha256")
  .update(
    JSON.stringify([
      process.env.COMMERCETOOLS_PROJECT_KEY,
      process.env.COMMERCETOOLS_REGION,
      process.env.COMMERCETOOLS_CATALOG_STORE_KEY,
      process.env.COMMERCETOOLS_CATALOG_DISTRIBUTION_CHANNEL_ID,
      process.env.COMMERCETOOLS_CATALOG_SUPPLY_CHANNEL_ID,
    ])
  )
  .digest("hex");
export const catalogMigrationStore = FileMigrationStore.layer({
  directory: fileURLToPath(new URL(`.migrate/${target}`, import.meta.url)),
});
const catalogs = loadCatalogSources(process.env);
export default defineMigrationCliConfig({
  registry: makeCatalogRegistry({
    catalogs,
    destination: makeCatalogDestination(catalogClient, catalogs),
    store: catalogMigrationStore,
  }),
});
