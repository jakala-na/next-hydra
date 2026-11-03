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
        const catalog = yield* loadProvisioningCatalog(options.directory);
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
            applyCompanyCatalogs: (setup, locations) =>
              Effect.gen(function* () {
                if (!setup.selling) {
                  return yield* new DestinationError({
                    message: "Missing selling catalog.",
                  });
                }
                const companies = yield* Effect.forEach(
                  [...locations],
                  ([businessUnitKey, id]) =>
                    units.readLocation(id).pipe(
                      Effect.map((location) => ({
                        businessUnitKey,
                        companyId: location.company.id,
                        companyLocationIds: [id],
                      }))
                    )
                );
                const resolved = yield* Schema.decodeUnknownEffect(
                  CompanyCatalogBindings
                )({ ...bindings, companies });
                yield* makeCompanyCatalogDestination(
                  targets.settings,
                  resolved,
                  setup.files.catalogName,
                  setup.selling.key
                )(setup.plans);
              }).pipe(
                Effect.mapError(
                  () =>
                    new DestinationError({
                      message: "Shopify company catalog assignment failed.",
                    })
                )
              ),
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
