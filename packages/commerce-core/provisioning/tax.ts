import { Effect, Path, Schema } from "effect";
import {
  DestinationError,
  MigrationDefinition,
  MigrationReferenceLookup,
  SourceIdentity,
} from "migrate-sdk";
import type { AnySelfContainedMigrationDefinition } from "migrate-sdk";
import { InMemorySource } from "migrate-sdk/sources/in-memory";

import { CatalogTaxSetup, validateCatalogTaxSetup } from "../catalog/tax";
import {
  loadProvisioningCatalog,
  readProfileDocument,
  sourceRevision,
} from "./pipeline";
import type { ProfilePreparation, ProvisioningStore } from "./pipeline";

export const loadTaxSetup = (options: ProfilePreparation) =>
  Effect.gen(function* () {
    if (!options.taxesFile && !options.taxConfigFile) {
      return undefined;
    }
    if (!options.taxesFile || !options.taxConfigFile) {
      return yield* new DestinationError({
        message:
          "Supply both --taxes (shared classifications and assignments) and --tax-config (provider settings).",
      });
    }
    const path = yield* Path.Path;
    const catalog = yield* loadProvisioningCatalog(options.directory);
    const setup = yield* readProfileDocument(
      CatalogTaxSetup,
      path.resolve(options.taxesFile)
    );
    yield* Effect.try({
      catch: (cause) =>
        new DestinationError({
          cause,
          message:
            cause instanceof Error
              ? cause.message
              : "Invalid catalog tax assignments.",
        }),
      try: () => {
        validateCatalogTaxSetup(setup, catalog.catalogs);
      },
    });
    return { catalog, configFile: path.resolve(options.taxConfigFile), setup };
  }).pipe(
    Effect.mapError((cause) =>
      cause instanceof DestinationError
        ? cause
        : new DestinationError({
            cause,
            message:
              "Could not read tax setup JSON. Check --taxes, --tax-config and the catalog profile.",
          })
    )
  );

/** A failed native write remains retryable; the SDK records success only after all assignments finish. */
export const makeTaxDefinition = (options: {
  readonly dependencies: readonly AnySelfContainedMigrationDefinition[];
  readonly products: readonly {
    readonly definition: AnySelfContainedMigrationDefinition;
    readonly key: string;
  }[];
  readonly revision: readonly Schema.Json[];
  readonly apply: (
    products: ReadonlyMap<string, string>
  ) => Effect.Effect<void, DestinationError>;
  readonly store: ProvisioningStore;
}) =>
  MigrationDefinition.make({
    dependencies: { required: options.dependencies.map(({ id }) => id) },
    group: "provision",
    id: "tax-configuration",
    process: () =>
      Effect.gen(function* () {
        const lookup = yield* MigrationReferenceLookup;
        const products = new Map<string, string>();
        for (const resource of options.products) {
          const reference = yield* lookup.lookup({
            definition: resource.definition,
            sourceIdentityKey: resource.key,
          });
          if (reference?.status !== "migrated") {
            return yield* new DestinationError({
              message: `Tax setup requires a successfully published Product: ${resource.key}`,
            });
          }
          const native = yield* Schema.decodeUnknownEffect(
            Schema.Struct({ id: Schema.NonEmptyString })
          )(reference.trackingRecord).pipe(
            Effect.mapError(
              (cause) =>
                new DestinationError({
                  cause,
                  message: `Missing native Product reference: ${resource.key}`,
                })
            )
          );
          products.set(resource.key, native.id);
        }
        yield* options.apply(products);
      }),
    source: InMemorySource.make({
      identity: SourceIdentity.make({
        id: "tax-setup@v1",
        schema: SourceIdentity.key("key", Schema.NonEmptyString),
      }),
      sourceSchema: Schema.String,
      items: [
        {
          identityKey: "tax-configuration",
          item: "tax-configuration",
          version: sourceRevision(options.revision),
        },
      ],
    }),
    store: options.store,
  });
