import { createHash } from "node:crypto";

import { Effect, FileSystem, Schema } from "effect";
import type { Layer } from "effect";
import {
  DestinationError,
  MigrationDefinition,
  MigrationReferenceLookup,
  SourceIdentity,
  Tracking,
} from "migrate-sdk";
import type {
  AnySelfContainedMigrationDefinition,
  MigrationStore,
  MigrationStoreError,
} from "migrate-sdk";
import { InMemorySource } from "migrate-sdk/sources/in-memory";

export const ProvisionedResource = Schema.Struct({
  id: Schema.NonEmptyString,
  key: Schema.NonEmptyString,
});
export type ProvisionedResource = typeof ProvisionedResource.Type;

const tracking = Tracking.record({
  id: "domain-resource@v1",
  schema: ProvisionedResource,
});

const sourceIdentity = SourceIdentity.make({
  id: "domain-resource-key@v1",
  schema: SourceIdentity.key("key", Schema.NonEmptyString),
});

/** JSON is the encoded representation of the domain input, including Redacted fields. */
export const decodeJsonInputs = <A, I>(
  schema: Schema.Codec<A, I>,
  json: string
) =>
  Schema.decodeUnknownEffect(
    Schema.fromJsonString(Schema.toCodecJson(Schema.Array(schema)))
  )(json, {
    onExcessProperty: "error",
  });

export const readJsonInputs = <A, I>(
  schema: Schema.Codec<A, I>,
  path: string
) =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(path)),
    Effect.flatMap((json) => decodeJsonInputs(schema, json))
  );

export const jsonInputSchema = <A, I>(schema: Schema.Codec<A, I>) => {
  const document = Schema.toJsonSchemaDocument(
    Schema.toEncoded(Schema.toCodecJson(Schema.Array(schema))),
    { onExcessProperty: "error" }
  );
  return {
    $defs: document.definitions,
    $schema: "https://json-schema.org/draft/2020-12/schema",
    ...document.schema,
  };
};

export interface ProvisioningReferences {
  /** Resolves one already-migrated record, never a global provider ID map. */
  readonly get: (
    definition: AnySelfContainedMigrationDefinition,
    key: string
  ) => Effect.Effect<ProvisionedResource, DestinationError>;
}

/** A provider plugin returns the same entity shape used by domain application code. */
export interface JsonMigrationDestination<A, B, BI> {
  readonly entity: Schema.Codec<B, BI>;
  readonly reference: (entity: B, input: A) => ProvisionedResource;
  readonly write: (
    input: A,
    references: ProvisioningReferences
  ) => Effect.Effect<B, DestinationError>;
}

export interface JsonMigrationInput<A, I> {
  readonly schema: Schema.Codec<A, I>;
  readonly items: readonly A[];
  readonly key: (item: A) => string;
}

/** Build only after every selected file and its references have been validated. */
export const makeJsonMigration = <A, I, B, BI>(options: {
  readonly id: string;
  readonly group: string;
  readonly input: JsonMigrationInput<A, I>;
  readonly destination: JsonMigrationDestination<A, B, BI>;
  readonly store: Layer.Layer<MigrationStore, MigrationStoreError>;
  readonly dependencies?: readonly AnySelfContainedMigrationDefinition[];
  /** Include source dependencies and mapping revision in each record's version. */
  readonly revision: string;
}) =>
  Effect.gen(function* () {
    const codec = Schema.toCodecJson(options.input.schema);
    const keys = new Set<string>();
    const items = yield* Effect.forEach((item: A) =>
      Effect.gen(function* () {
        const key = options.input.key(item);
        if (!key || keys.has(key)) {
          return yield* new DestinationError({
            message: `${options.id}: duplicate or empty source key`,
          });
        }
        keys.add(key);
        const encoded = yield* Schema.encodeEffect(codec)(item);
        return {
          identityKey: key,
          item: encoded,
          version: createHash("sha256")
            .update(JSON.stringify([options.revision, encoded]))
            .digest("hex"),
        };
      })
    )(options.input.items);
    return MigrationDefinition.make({
      dependencies: {
        required: (options.dependencies ?? []).map(
          (definition) => definition.id
        ),
      },
      execution: { process: { concurrency: 1 } },
      group: options.group,
      id: options.id,
      process: (entry) =>
        Effect.gen(function* () {
          const lookup = yield* MigrationReferenceLookup;
          const references: ProvisioningReferences = {
            get: (definition, key) =>
              lookup.lookup({ definition, sourceIdentityKey: key }).pipe(
                Effect.flatMap((resource) =>
                  resource?.status === "migrated"
                    ? Schema.decodeUnknownEffect(ProvisionedResource)(
                        resource.trackingRecord
                      ).pipe(
                        Effect.mapError(
                          () =>
                            new DestinationError({
                              message: `${definition.id}: invalid resource reference`,
                            })
                        )
                      )
                    : Effect.fail(
                        new DestinationError({
                          message: `${definition.id}: referenced source has not migrated`,
                        })
                      )
                ),
                Effect.mapError(
                  () =>
                    new DestinationError({
                      message: `${definition.id}: resource reference unavailable`,
                    })
                )
              ),
          };
          const entity = yield* options.destination.write(
            entry.item,
            references
          );
          const validated = yield* Schema.decodeUnknownEffect(
            Schema.toType(options.destination.entity)
          )(entity).pipe(
            Effect.mapError(
              () =>
                new DestinationError({
                  message: `${options.id}: destination returned an invalid domain entity`,
                })
            )
          );
          const reference = yield* Schema.decodeUnknownEffect(
            ProvisionedResource
          )(options.destination.reference(validated, entry.item)).pipe(
            Effect.mapError(
              () =>
                new DestinationError({
                  message: `${options.id}: destination returned an invalid identity`,
                })
            )
          );
          if (reference.key !== options.input.key(entry.item)) {
            return yield* new DestinationError({
              message: `${options.id}: destination changed the source key`,
            });
          }
          yield* Tracking.setRecord(reference);
        }),
      source: InMemorySource.make({
        batchSize: Math.max(1, items.length),
        identity: sourceIdentity,
        items,
        sourceSchema: codec,
      }),
      store: options.store,
      tracking,
    });
  }).pipe(
    Effect.mapError((error) =>
      error._tag === "DestinationError"
        ? error
        : new DestinationError({
            message: `${options.id}: invalid migration source data`,
          })
    )
  );
