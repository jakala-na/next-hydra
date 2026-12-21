import { readSourceFile } from "@repo/cli-core/json-migrations";
/* oxlint-disable anti-slop-effect/no-service-constructor-imports -- This CLI composition root assembles provider-owned Migrate destinations. */
import { prepareBusinessUnitProfile } from "@repo/commerce-b2b/provisioning/pipeline";
import {
  CommerceProvisioningProfile,
  loadProvisioningCatalog,
  readProfileDocument,
  sourceRevision,
} from "@repo/commerce-data/migrate";
import { Effect, Layer, Schema } from "effect";
import { DestinationError } from "migrate-sdk";

import {
  CompanyCatalogBindings,
  validateCompanyCatalogBindings,
} from "../catalog/b2b";
import { makeCompanyCatalogMigrations } from "../catalog/company-migrations";
import { makeMarketInventoryMigration } from "../catalog/market-inventory";
import { catalogProductsId } from "../catalog/migrations";
import { makeProjectSetupMigrations } from "../catalog/project-setup";
import { makeBusinessUnitProvisioner } from "./business-units";
import { prepareTargets } from "./profile";
import { withTaxSetup } from "./tax";

export const b2bProvisioningProfileLayer = Layer.succeed(
  CommerceProvisioningProfile,
  {
    prepare: (options) =>
      Effect.gen(function* () {
        if (!options.bindingsFile) {
          return yield* new DestinationError({
            message:
              "Supply --bindings with explicit Commercetools Customer Group and Store channel mappings.",
          });
        }
        const bindings = yield* readProfileDocument(
          CompanyCatalogBindings,
          options.bindingsFile
        );
        const loadCatalog = loadProvisioningCatalog(options.directory);
        const catalog = yield* loadCatalog;
        const readCatalog = readSourceFile(loadCatalog).pipe(
          Effect.mapError(
            (cause) =>
              new DestinationError({
                cause,
                message: "Unable to read company provisioning sources",
              })
          )
        );
        const readPlans = readCatalog.pipe(Effect.map(({ plans }) => plans));
        yield* Effect.try({
          catch: () =>
            new DestinationError({
              message: "Invalid Commercetools company catalog mappings.",
            }),
          try: () => {
            validateCompanyCatalogBindings(bindings, catalog.plans);
          },
        });
        const base = yield* prepareTargets(options.config);
        const targets = yield* withTaxSetup(options, base, base.client);
        const units = makeBusinessUnitProvisioner(targets.client);
        return yield* prepareBusinessUnitProfile(
          options,
          {
            ...targets,
            ...units,
            companyCatalogMigrations: (
              setup,
              businessUnits,
              definitions,
              store
            ) =>
              Effect.gen(function* () {
                const { storeSetup } = setup;
                const name = setup.files.catalogName;
                const products = definitions.find(
                  ({ id }) => id === catalogProductsId(name)
                );
                const channels = definitions.find(
                  ({ id }) => id === "commercetools-channels"
                );
                const stores = definitions.find(
                  ({ id }) => id === "commercetools-stores"
                );
                if (!storeSetup || !products || !channels || !stores) {
                  return yield* new DestinationError({
                    message:
                      "Missing Store setup, Product, Channel or Store migration.",
                  });
                }
                return yield* makeCompanyCatalogMigrations({
                  bindings,
                  channels,
                  client: base.catalogClient,
                  group: "provision",
                  products,
                  readPlans,
                  sourceCatalog: name,
                  store,
                  storeSetupKey: storeSetup.key,
                  stores,
                  units: businessUnits,
                });
              }),
            projectSetupMigrations: (setup, store, definitions) =>
              Effect.gen(function* () {
                const name = setup.files.catalogName;
                const products = definitions.find(
                  ({ id }) => id === catalogProductsId(name)
                );
                if (!products || !setup.storeSetup) {
                  return yield* new DestinationError({
                    message: `Missing Product migration for ${name}`,
                  });
                }
                const project = yield* makeProjectSetupMigrations({
                  bindings,
                  client: base.catalogClient,
                  readSetup: readCatalog.pipe(
                    Effect.flatMap(({ storeSetup, plans }) =>
                      storeSetup
                        ? Effect.succeed({ plans, stores: storeSetup.stores })
                        : Effect.fail(
                            new DestinationError({
                              message: "Missing company Store setup",
                            })
                          )
                    )
                  ),
                  store,
                });
                const stock = makeMarketInventoryMigration({
                  bindings,
                  catalog: name,
                  channels: project.channels,
                  client: base.catalogClient,
                  group: "provision",
                  products,
                  readPlans,
                  store,
                });
                return {
                  ...project,
                  definitions: [...project.definitions, stock],
                };
              }),
          },
          sourceRevision(["native-business-unit-customer-groups-v1", bindings])
        );
      }).pipe(
        Effect.mapError((cause) =>
          Schema.is(DestinationError)(cause)
            ? cause
            : new DestinationError({
                message:
                  "Invalid Commercetools B2B setup profile, catalog mappings or configuration.",
              })
        )
      ),
  }
);
