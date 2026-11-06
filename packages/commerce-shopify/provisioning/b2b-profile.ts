import {
  ProvisionedResource,
  readSourceFile,
} from "@repo/cli-core/json-migrations";
/* oxlint-disable anti-slop-effect/no-service-constructor-imports -- This CLI composition root assembles provider-owned Migrate destinations. */
import { prepareBusinessUnitProfile } from "@repo/commerce-b2b/provisioning/pipeline";
import {
  CommerceProvisioningProfile,
  loadProvisioningCatalog,
  readProfileDocument,
  sourceRevision,
} from "@repo/commerce-core/provisioning/pipeline";
import { Effect, Layer, Schema } from "effect";
import { DestinationError } from "migrate-sdk";

import {
  CompanyCatalogBindings,
  makeCompanyCatalogDestination,
  validateCompanyCatalogPolicies,
} from "../catalog/b2b";
import { makeCompanyCatalogMigrations } from "../catalog/company-migrations";
import { trackedShopifyRecord } from "../catalog/migrations";
import { makeBusinessUnitProvisioner } from "./business-units";
import { prepareTargets } from "./profile";
import { withTaxSetup } from "./tax";

export const ProvisioningCatalogBindings = Schema.Struct({
  pricingGroups: CompanyCatalogBindings.fields.pricingGroups,
});
export const b2bProvisioningProfileLayer = Layer.succeed(
  CommerceProvisioningProfile,
  {
    prepare: (options) =>
      Effect.gen(function* () {
        if (!options.bindingsFile) {
          return yield* new DestinationError({
            message:
              "Supply --bindings with explicit Shopify pricing group Market mappings.",
          });
        }
        const bindings = yield* readProfileDocument(
          ProvisioningCatalogBindings,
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
              message: "Invalid Shopify company catalog mappings.",
            }),
          try: () => {
            validateCompanyCatalogPolicies(bindings, catalog.plans);
          },
        });
        const base = yield* prepareTargets(options.config);
        const targets = yield* withTaxSetup(options, base, base.admin);
        const units = makeBusinessUnitProvisioner(targets.admin);
        return yield* prepareBusinessUnitProfile(
          options,
          {
            ...targets,
            ...units,
            companyCatalogMigrations: (
              setup,
              definitions,
              catalogDefinitions,
              store
            ) =>
              Effect.gen(function* () {
                const { selling } = setup;
                const products = catalogDefinitions.find(
                  ({ id }) => id === `${setup.files.catalogName}-products`
                );
                if (!selling || !products) {
                  return yield* new DestinationError({
                    message:
                      "Missing Shopify selling catalog or Product definition.",
                  });
                }
                return makeCompanyCatalogMigrations({
                  businessUnits: [...definitions.values()],
                  destination: makeCompanyCatalogDestination(
                    targets.settings,
                    bindings,
                    setup.files.catalogName,
                    selling.key
                  ),
                  group: "provision",
                  readPlans,
                  policies: bindings.pricingGroups,
                  products,
                  resolveBinding: (businessUnitKey) =>
                    Effect.gen(function* () {
                      const definition = definitions.get(businessUnitKey);
                      if (!definition) {
                        return yield* new DestinationError({
                          message: `Unknown Shopify Business Unit ${businessUnitKey}`,
                        });
                      }
                      const record = yield* trackedShopifyRecord(
                        definition,
                        businessUnitKey
                      );
                      if (!Schema.is(ProvisionedResource)(record)) {
                        return yield* new DestinationError({
                          message: `Invalid tracked Shopify Business Unit ${businessUnitKey}`,
                        });
                      }
                      const location = yield* units.readLocation(record.id);
                      return {
                        businessUnitKey,
                        companyId: location.company.id,
                        companyLocationIds: [record.id],
                      } as const;
                    }),
                  locationInput: (key) => definitions.get(key)?.id ?? null,
                  sellingKey: selling.key,
                  store,
                });
              }),
          },
          sourceRevision(bindings)
        );
      }).pipe(
        Effect.mapError((cause) =>
          cause instanceof DestinationError
            ? cause
            : new DestinationError({
                message:
                  "Invalid Shopify B2B setup profile, catalog mappings or configuration.",
              })
        )
      ),
  }
);
