import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

import { createApiBuilderFromCtpClient } from "@commercetools/platform-sdk";
import { ClientBuilder } from "@commercetools/ts-client";
import {
  catalogReaders,
  loadCompanyCatalogSetup,
} from "@repo/commerce-data/catalog/files";
import type { CatalogMigrationOptions } from "@repo/commerce-data/catalog/files";
import { readShippingSetup } from "@repo/commerce-data/shipping";
import { Effect, Schema } from "effect";
import { DestinationError, MigrationDefinitionRegistry } from "migrate-sdk";
import { defineMigrationCliConfig } from "migrate-sdk/cli";
import { FileMigrationStore } from "migrate-sdk/stores/file";

import { catalogKeys } from "../config/keys";
import {
  CompanyCatalogBindings,
  // oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Provider-owned migration composition root.
  validateCompanyCatalogBindings,
} from "./b2b";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- The CLI config assembles the migration registry.
import { makeCompanyCatalogMigrations } from "./company-migrations";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- This Migrate configuration is the import tool composition root.
import { makeCatalogDestination, makeCatalogSdk } from "./destination";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- The CLI config assembles the migration registry.
import { makeMarketInventoryMigration } from "./market-inventory";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Registry assembly belongs to the import composition root.
import { catalogProductsId, makeCatalogRegistry } from "./migrations";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- The CLI config assembles the migration registry.
import { makeProjectSetupMigrations } from "./project-setup";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- CLI registry assembly.
import { makeShippingMigrations } from "./shipping-migrations";

const ProjectEnvironment = Schema.Struct({
  COMMERCETOOLS_CLIENT_ID: Schema.NonEmptyString,
  COMMERCETOOLS_CLIENT_SECRET: Schema.NonEmptyString,
  COMMERCETOOLS_PROJECT_KEY: Schema.NonEmptyString,
  COMMERCETOOLS_REGION: Schema.String.check(
    Schema.isPattern(/^[a-z0-9-]+\.(?:gcp|aws)$/u)
  ),
  COMMERCETOOLS_SCOPE: Schema.NonEmptyString,
});
const CatalogEnvironment = Schema.Struct({
  COMMERCETOOLS_CATALOG_DISTRIBUTION_CHANNEL_ID: Schema.NonEmptyString,
  COMMERCETOOLS_CATALOG_STORE_KEY: Schema.NonEmptyString,
  COMMERCETOOLS_CATALOG_SUPPLY_CHANNEL_ID: Schema.optionalKey(
    Schema.NonEmptyString
  ),
});
// Caching the lazy credential boundary lets plan/list operate without credentials.
const makeProjectClient = (
  environment: NonNullable<CatalogMigrationOptions["environment"]>
) =>
  Effect.runSync(
    Effect.cached(
      Schema.decodeUnknownEffect(ProjectEnvironment)(environment).pipe(
        Effect.mapError(
          () =>
            new DestinationError({
              message:
                "Configure commercetools project credentials in catalog/.env",
            })
        ),
        Effect.map((settings) => {
          const connection = new ClientBuilder()
            .withProjectKey(settings.COMMERCETOOLS_PROJECT_KEY)
            .withClientCredentialsFlow({
              credentials: {
                clientId: settings.COMMERCETOOLS_CLIENT_ID,
                clientSecret: settings.COMMERCETOOLS_CLIENT_SECRET,
              },
              host: `https://auth.${settings.COMMERCETOOLS_REGION}.commercetools.com`,
              httpClient: fetch,
              projectKey: settings.COMMERCETOOLS_PROJECT_KEY,
              scopes: settings.COMMERCETOOLS_SCOPE.split(" "),
            })
            .withHttpMiddleware({
              enableRetry: false,
              host: `https://api.${settings.COMMERCETOOLS_REGION}.commercetools.com`,
              httpClient: fetch,
            })
            .build();
          return makeCatalogSdk(
            createApiBuilderFromCtpClient(connection),
            settings.COMMERCETOOLS_PROJECT_KEY
          );
        })
      )
    )
  );
export const defineCatalogMigrationConfig = (
  options: CatalogMigrationOptions & {
    readonly shipping?: {
      readonly file: string | URL;
      readonly taxCategoryKey: string;
    };
  }
) => {
  const environmentFile = new URL(".env", import.meta.url);
  if (!options.environment && existsSync(environmentFile)) {
    loadEnvFile(fileURLToPath(environmentFile));
  }
  const environment = options.environment ?? catalogKeys();
  const projectClient = makeProjectClient(environment);
  const catalogClient = Effect.gen(function* () {
    const client = yield* projectClient;
    const target = yield* Schema.decodeUnknownEffect(CatalogEnvironment)(
      environment
    ).pipe(
      Effect.mapError(
        (cause) =>
          new DestinationError({
            cause,
            message:
              "Configure the commercetools catalog Store key and channel IDs",
          })
      )
    );
    return {
      ...client,
      distributionChannelId:
        target.COMMERCETOOLS_CATALOG_DISTRIBUTION_CHANNEL_ID,
      storeKey: target.COMMERCETOOLS_CATALOG_STORE_KEY,
      supplyChannelId: target.COMMERCETOOLS_CATALOG_SUPPLY_CHANNEL_ID,
    };
  });
  const target = createHash("sha256")
    .update(
      JSON.stringify([
        environment.COMMERCETOOLS_PROJECT_KEY,
        environment.COMMERCETOOLS_REGION,
        environment.COMMERCETOOLS_CATALOG_STORE_KEY,
        environment.COMMERCETOOLS_CATALOG_DISTRIBUTION_CHANNEL_ID,
        environment.COMMERCETOOLS_CATALOG_SUPPLY_CHANNEL_ID,
      ])
    )
    .digest("hex");
  const catalogMigrationStore = FileMigrationStore.layer({
    directory: path.join(
      options.stateDirectory instanceof URL
        ? fileURLToPath(options.stateDirectory)
        : options.stateDirectory,
      target
    ),
  });
  const readers = catalogReaders(options.catalogs);
  const registry = makeCatalogRegistry({
    destination: makeCatalogDestination(catalogClient, undefined, readers),
    readers,
    store: catalogMigrationStore,
  });
  const { shipping } = options;
  const shippingDefinitions =
    shipping === undefined
      ? []
      : Effect.runSync(
          Effect.gen(function* () {
            const read = readShippingSetup(shipping.file);
            yield* read;
            const taxCategoryKey = yield* Schema.decodeEffect(
              Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{2,256}$/u))
            )(shipping.taxCategoryKey);
            return makeShippingMigrations({
              client: projectClient.pipe(Effect.map(({ apiRoot }) => apiRoot)),
              read,
              store: catalogMigrationStore,
              taxCategoryKey,
            });
          })
        );
  const baseDefinitions = [...registry.definitions(), ...shippingDefinitions];
  const { company } = options;
  if (!company) {
    return defineMigrationCliConfig({
      registry: MigrationDefinitionRegistry.make({
        definitions: baseDefinitions,
      }),
    });
  }

  const readSetup = Effect.try({
    catch: (cause) =>
      new DestinationError({
        cause,
        message: "Unable to read the company catalog source",
      }),
    try: () => loadCompanyCatalogSetup(company, options.catalogs),
  });
  const setup = Effect.runSync(readSetup);
  const bindings = Schema.decodeSync(
    Schema.fromJsonString(CompanyCatalogBindings)
  )(readFileSync(company.bindingsFile, "utf-8"), { onExcessProperty: "error" });
  validateCompanyCatalogBindings(bindings, setup.plans);
  const projectSetup = Effect.runSync(
    makeProjectSetupMigrations({
      bindings,
      client: catalogClient,
      readSetup: readSetup.pipe(
        Effect.map(({ storeSetup, plans }) => ({
          plans,
          stores: storeSetup.stores,
        }))
      ),
      store: catalogMigrationStore,
    })
  );
  const group = "b2b-companies";
  const sourceProducts = baseDefinitions.find(
    ({ id }) => id === catalogProductsId(setup.storeSetup.sourceCatalog)
  );
  if (!sourceProducts) {
    throw new Error(
      `Missing Product migration for ${setup.storeSetup.sourceCatalog}`
    );
  }
  const marketInventory = makeMarketInventoryMigration({
    bindings,
    catalog: setup.storeSetup.sourceCatalog,
    channels: projectSetup.channels,
    client: catalogClient,
    group,
    products: sourceProducts,
    readPlans: readSetup.pipe(Effect.map(({ plans }) => plans)),
    store: catalogMigrationStore,
  });
  const companyDefinitions = Effect.runSync(
    makeCompanyCatalogMigrations({
      bindings,
      channels: projectSetup.channels,
      client: catalogClient,
      group,
      products: sourceProducts,
      readPlans: readSetup.pipe(Effect.map(({ plans }) => plans)),
      sourceCatalog: setup.storeSetup.sourceCatalog,
      store: catalogMigrationStore,
      storeSetupKey: setup.storeSetup.key,
      stores: projectSetup.stores,
    })
  );
  return defineMigrationCliConfig({
    registry: MigrationDefinitionRegistry.make({
      definitions: [
        ...baseDefinitions,
        ...projectSetup.definitions,
        marketInventory,
        ...companyDefinitions,
      ],
    }),
  });
};
