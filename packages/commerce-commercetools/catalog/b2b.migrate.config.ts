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

import {
  CompanyCatalogBindings,
  // oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Provider-owned migration composition root.
  makeCompanyCatalogDestination,
  validateCompanyCatalogBindings,
} from "./b2b";
import base, { catalogClient } from "./migrate.config";

const setup = loadCompanyCatalogSetup(process.env);
const encodedBindings = process.env.COMMERCE_B2B_BINDINGS_FILE
  ? readFileSync(process.env.COMMERCE_B2B_BINDINGS_FILE, "utf-8")
  : "[]";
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
      process.env.COMMERCETOOLS_PROJECT_KEY,
      process.env.COMMERCETOOLS_REGION,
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
  catalogClient.pipe(Effect.map(({ apiRoot }) => apiRoot)),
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
  process: (entry) => {
    const plan = setup.plans.find(
      ({ assignment }) => assignment.key === entry.item
    );
    return plan
      ? apply(plan)
      : Effect.fail(
          new DestinationError({
            message: `Unknown company catalog ${entry.item}`,
          })
        );
  },
  source: InMemorySource.make({
    identity,
    items: setup.plans.map(({ assignment }) => ({
      identityKey: assignment.key,
      item: assignment.key,
      version: `company-customer-groups-v1:${revision}`,
    })),
    sourceSchema: Schema.String,
  }),
  store,
});
export default defineMigrationCliConfig({
  registry: MigrationDefinitionRegistry.make({
    definitions: [...base.registry.definitions(), definition],
  }),
});
