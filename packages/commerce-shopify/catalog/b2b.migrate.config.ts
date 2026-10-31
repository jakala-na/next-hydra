import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { loadCompanyCatalogSetup } from "@repo/commerce-core/catalog/files";
import { Effect, Schema } from "effect";
import {
  DestinationError,
  MigrationDefinition,
  MigrationDefinitionRegistry,
  SourceIdentity,
} from "migrate-sdk";
import { defineMigrationCliConfig } from "migrate-sdk/cli";
import { InMemorySource } from "migrate-sdk/sources/in-memory";
import { FileMigrationStore } from "migrate-sdk/stores/file";

// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Provider-owned migration composition root.
import {
  CompanyCatalogBindings,
  // oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Provider-owned migration composition root.
  makeCompanyCatalogDestination,
  validateCompanyCatalogBindings,
} from "./b2b";
import base, { catalogSettings } from "./migrate.config";

const setup = loadCompanyCatalogSetup(process.env);
const encodedBindings = process.env.COMMERCE_B2B_BINDINGS_FILE
  ? readFileSync(process.env.COMMERCE_B2B_BINDINGS_FILE, "utf-8")
  : "{}";
const bindings = Schema.decodeUnknownSync(
  Schema.fromJsonString(CompanyCatalogBindings)
)(encodedBindings);
validateCompanyCatalogBindings(bindings, setup.plans);
const revision = createHash("sha256")
  .update(JSON.stringify([setup.selling, setup.plans, bindings]))
  .digest("hex");
const target = createHash("sha256")
  .update(
    JSON.stringify([
      process.env.SHOPIFY_STORE_DOMAIN,
      setup.selling.key,
      bindings,
    ])
  )
  .digest("hex");
const store = FileMigrationStore.layer({
  directory: fileURLToPath(
    new URL(`.migrate/companies-${target}`, import.meta.url)
  ),
});
const apply = makeCompanyCatalogDestination(
  catalogSettings,
  bindings,
  setup.selling.sourceCatalog,
  setup.selling.key
);
const identity = SourceIdentity.make({
  id: "company-catalog-key@v1",
  schema: SourceIdentity.key("key", Schema.NonEmptyString),
});
const definition = MigrationDefinition.make({
  dependencies: { required: [`${setup.selling.sourceCatalog}-publication`] },
  execution: { process: { concurrency: 1 } },
  group: "b2b-companies",
  id: "b2b-company-catalogs",
  process: (entry) =>
    entry.item === setup.selling.key
      ? apply(setup.plans)
      : Effect.fail(
          new DestinationError({ message: "Unknown company Markets setup" })
        ),
  source: InMemorySource.make({
    identity,
    items: [
      {
        identityKey: setup.selling.key,
        item: setup.selling.key,
        version: `company-prices-v3:${revision}`,
      },
    ],
    sourceSchema: Schema.String,
  }),
  store,
});
export default defineMigrationCliConfig({
  registry: MigrationDefinitionRegistry.make({
    definitions: [...base.registry.definitions(), definition],
  }),
});
