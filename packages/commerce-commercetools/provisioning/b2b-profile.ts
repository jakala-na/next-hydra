/* oxlint-disable anti-slop-effect/no-service-constructor-imports -- This CLI composition root assembles provider-owned Migrate destinations. */
import { prepareBusinessUnitProfile } from "@repo/commerce-b2b/provisioning/pipeline";
import {
  CommerceProvisioningProfile,
  loadProvisioningCatalog,
  readProfileDocument,
  sourceRevision,
} from "@repo/commerce-core/provisioning/pipeline";
import { Config, ConfigProvider, Effect, Layer } from "effect";
import { DestinationError } from "migrate-sdk";

import {
  CompanyCatalogBindings,
  makeCompanyCatalogDestination,
  validateCompanyCatalogBindings,
} from "../catalog/b2b";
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
        const catalog = yield* loadProvisioningCatalog(options.directory);
        yield* Effect.try({
          catch: () =>
            new DestinationError({
              message: "Invalid Commercetools company catalog mappings.",
            }),
          try: () => {
            validateCompanyCatalogBindings(bindings, catalog.plans);
          },
        });
        const role = yield* Config.String(
          "COMMERCETOOLS_PROVISIONING_BUYER_ROLE_KEY"
        ).pipe(
          Effect.provideService(ConfigProvider.ConfigProvider, options.config)
        );
        const base = yield* prepareTargets(options.config);
        const targets = yield* withTaxSetup(options, base, base.client);
        const units = makeBusinessUnitProvisioner(targets.client, role);
        return yield* prepareBusinessUnitProfile(
          options,
          {
            ...targets,
            ...units,
            applyCompanyCatalogs: (setup) =>
              setup.selling
                ? Effect.forEach(
                    setup.plans,
                    makeCompanyCatalogDestination(
                      targets.client,
                      bindings,
                      setup.files.catalogName,
                      setup.selling.key
                    ),
                    { discard: true }
                  )
                : Effect.fail(
                    new DestinationError({
                      message: "Missing selling catalog.",
                    })
                  ),
          },
          sourceRevision([
            "native-business-unit-customer-groups-v1",
            bindings,
            role,
          ])
        );
      }).pipe(
        Effect.mapError((cause) =>
          cause instanceof DestinationError
            ? cause
            : new DestinationError({
                message:
                  "Invalid Commercetools B2B setup profile, catalog mappings or configuration.",
              })
        )
      ),
  }
);
