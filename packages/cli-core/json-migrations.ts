import { createHash } from "node:crypto";

import { Effect, FileSystem, Schema } from "effect";
import type { Layer, Path } from "effect";
import {
  DestinationError,
  MigrationDefinition,
  MigrationReferenceLookup,
  MigrationStore,
  SourceError,
  SourceIdentity,
  Tracking,
} from "migrate-sdk";
import type {
  AnySelfContainedMigrationDefinition,
  DestinationJournal,
  DestinationStubPipeline,
  MigrationItemState,
  MigrationStoreError,
} from "migrate-sdk";
import {
  DocumentFetchers,
  DocumentParsers,
  DocumentSource,
} from "migrate-sdk/sources/document";
import { FileMigrationStorePlatform } from "migrate-sdk/stores/file";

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

export interface DocumentRow<A> {
  readonly key: string;
  readonly item: A;
  readonly inputs?: Schema.Json;
}

/** A fetch reads the authored input again for discovery and targeted lookup. */
export const documentRows = <A, E>(
  schema: Schema.Codec<A, A>,
  read: Effect.Effect<readonly DocumentRow<A>[], E>,
  identity = sourceIdentity
) => {
  const row = Schema.Struct({
    inputs: Schema.optionalKey(Schema.Json),
    key: Schema.NonEmptyString,
    payload: schema,
  });
  const documentSchema = Schema.Struct({ rows: Schema.Array(row) });
  const encodeDocument = Schema.encodeEffect(
    Schema.fromJsonString(documentSchema)
  );
  const fetcher = DocumentFetchers.effect({
    cursorSchema: Schema.Null,
    read: () =>
      read.pipe(
        Effect.map((rows) => ({
          rows: rows.map(({ item, ...fields }) => ({
            ...fields,
            payload: item,
          })),
        })),
        Effect.flatMap((resource) =>
          encodeDocument(resource).pipe(
            Effect.map((text) => ({
              // Restart discovery if rows shift between cursor windows.
              fingerprint: createHash("sha256").update(text).digest("hex"),
              resource,
            }))
          )
        ),
        Effect.mapError(
          (cause) =>
            new SourceError({
              cause,
              message: "Unable to read migration source document",
            })
        )
      ),
  });
  return DocumentSource.make({
    batchSize: 50,
    countTotal: ({ countResource }) =>
      fetcher.read(null).pipe(Effect.flatMap(countResource)),
    fetcher,
    identity: {
      id: identity.id,
      key: ({ item }: { readonly item: { readonly key: string } }) => item.key,
      schema: identity.schema,
    },
    lookup: { kind: "scan" },
    parser: DocumentParsers.schema("migration-source-rows", documentSchema),
    selector: { item: (document) => document.rows },
    version: { kind: "content-hash" },
  });
};

/** JSON is the encoded representation of the domain input, including Redacted fields. */
export const decodeJsonInputs = <A, I>(
  schema: Schema.Codec<A, I>,
  json: string
) =>
  Schema.decodeEffect(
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

export const readSourceFile = <A, E>(
  read: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>
) => read.pipe(Effect.provide(FileMigrationStorePlatform.node));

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
    references: ProvisioningReferences,
    previous?: ProvisionedResource,
    journal?: DestinationJournal
  ) => Effect.Effect<B, DestinationError, Tracking | MigrationReferenceLookup>;
}

export type JsonMigrationInput<A, I, E = never> = {
  readonly schema: Schema.Codec<A, I>;
  readonly key: (item: A) => string;
} & (
  | {
      readonly read: Effect.Effect<readonly A[], E>;
      readonly items?: never;
    }
  | { readonly items: readonly A[]; readonly read?: never }
);

export const validateJsonMigrationKeys = <A>(
  id: string,
  items: readonly A[],
  key: (item: A) => string
) =>
  Effect.gen(function* () {
    const keys = new Set<string>();
    for (const item of items) {
      const value = key(item);
      if (!value || keys.has(value)) {
        return yield* new DestinationError({
          message: `${id}: duplicate or empty source key`,
        });
      }
      keys.add(value);
    }
  });

/** Build only after every selected file and its references have been validated. */
export const makeJsonMigration = <A, I, B, BI, E = never>(options: {
  readonly id: string;
  readonly group: string;
  readonly input: JsonMigrationInput<A, I, E>;
  readonly destination: JsonMigrationDestination<A, B, BI>;
  readonly stub?: (
    key: string,
    previous: MigrationItemState | null
  ) => Effect.Effect<ProvisionedResource, DestinationError, Tracking>;
  readonly store: Layer.Layer<MigrationStore, MigrationStoreError>;
  readonly dependencies?: readonly AnySelfContainedMigrationDefinition[];
  /** Include source dependencies and mapping revision in each record's version. */
  readonly revision: string;
}) =>
  Effect.gen(function* () {
    const codec = Schema.toCodecJson(options.input.schema);
    yield* validateJsonMigrationKeys(
      options.id,
      options.input.items ?? [],
      options.input.key
    );
    const createStub = options.stub;
    const stub: DestinationStubPipeline<DestinationError> | undefined =
      createStub
        ? ({ sourceIdentity: encoded }, { definitionId }) =>
            Effect.gen(function* () {
              const { key } = SourceIdentity.fromEncoded(
                sourceIdentity,
                encoded
              );
              // Lookup omits failed items. Recover any earlier acknowledged create
              // before issuing a non-idempotent stub request for that identity.
              const previous = yield* MigrationStore.pipe(
                Effect.flatMap((store) =>
                  store.getItemState(definitionId, encoded)
                ),
                Effect.provide(options.store),
                Effect.mapError(
                  (cause) =>
                    new DestinationError({
                      cause,
                      message: `Cannot recover stub for ${key}`,
                    })
                )
              );
              const resource = yield* createStub(key, previous);
              if (resource.key !== key) {
                return yield* new DestinationError({
                  message: `${options.id}: stub changed the source key`,
                });
              }
              yield* Tracking.setRecord(resource);
            })
        : undefined;
    return MigrationDefinition.make({
      ...(stub ? { stub } : {}),
      dependencies: {
        required: (options.dependencies ?? []).map(
          (definition) => definition.id
        ),
      },
      execution: { process: { concurrency: 1 } },
      group: options.group,
      id: options.id,
      process: (entry, { previousState }) =>
        Effect.gen(function* () {
          const input = yield* Schema.decodeEffect(codec)(
            entry.item.item.payload
          ).pipe(
            Effect.mapError(
              (cause) =>
                new DestinationError({
                  cause,
                  message: `${options.id}: invalid source item`,
                })
            )
          );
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
            input,
            references,
            previousState?.trackingRecord,
            previousState?.journal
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
          const reference = yield* Schema.decodeEffect(ProvisionedResource)(
            options.destination.reference(validated, input)
          ).pipe(
            Effect.mapError(
              () =>
                new DestinationError({
                  message: `${options.id}: destination returned an invalid identity`,
                })
            )
          );
          if (reference.key !== options.input.key(input)) {
            return yield* new DestinationError({
              message: `${options.id}: destination changed the source key`,
            });
          }
          yield* Tracking.setRecord(reference);
        }),
      source: documentRows(
        Schema.toEncoded(codec),
        (options.input.read ?? Effect.succeed(options.input.items ?? [])).pipe(
          Effect.flatMap(
            Effect.forEach((item: A) =>
              Schema.encodeEffect(codec)(item).pipe(
                Effect.map((encoded) => ({
                  inputs: options.revision,
                  item: encoded,
                  key: options.input.key(item),
                }))
              )
            )
          )
        )
      ),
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
