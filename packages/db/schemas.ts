import {
  Array as EffectArray,
  Effect,
  FileSystem,
  Order,
  Path,
  Schema,
} from "effect";

export const DatabaseSchemaId = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9-]{0,47}$/u)
);
/** Generation inputs only. Migration execution reads SQL directly from db/migrations. */
export const DatabaseSchema = Schema.Struct({
  id: DatabaseSchemaId,
  migrations: Schema.String,
  schema: Schema.NonEmptyArray(Schema.String),
});

export class DatabaseSchemaError extends Schema.TaggedError<DatabaseSchemaError>()(
  "DatabaseSchemaError",
  { message: Schema.String }
) {}

/** Recipes install generation configuration for their owning package's tables and snapshots. */
export const discoverDatabaseSchemas = Effect.fn("Database.discoverSchemas")(
  function* (directory: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    if (!(yield* fs.exists(directory))) {
      return [];
    }
    const files = yield* fs.readDirectory(directory);
    const schemas = yield* Effect.forEach(
      EffectArray.sort(
        files.filter((name) => name.endsWith(".json")),
        Order.String
      ),
      (name) =>
        fs.readFileString(path.join(directory, name)).pipe(
          Effect.flatMap(
            Schema.decodeUnknownEffect(Schema.fromJsonString(DatabaseSchema))
          ),
          Effect.mapError(
            () =>
              new DatabaseSchemaError({
                message: `Invalid database schema configuration: ${name}`,
              })
          )
        )
    );
    const seen = new Set<string>();
    for (const entry of schemas) {
      if (seen.has(entry.id)) {
        return yield* new DatabaseSchemaError({
          message: `Duplicate database schema: ${entry.id}`,
        });
      }
      seen.add(entry.id);
    }
    return schemas;
  }
);
