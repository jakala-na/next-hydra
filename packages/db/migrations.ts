import { Database } from "@repo/db";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { Effect, Schema } from "effect";

export interface MigrationOptions {
  readonly migrationsFolder: string;
  readonly migrationsSchema?: string;
}

export class DatabaseMigrationError extends Schema.TaggedError<DatabaseMigrationError>()(
  "DatabaseMigrationError",
  { cause: Schema.Defect(), message: Schema.String }
) {}

/** Drizzle owns migration discovery, ordering and its single native history table. */
export const migrateDatabase = Effect.fn("Database.migrate")(function* (
  options: MigrationOptions
) {
  const db = yield* Database;
  const migration = yield* Effect.try({
    catch: (cause) =>
      new DatabaseMigrationError({
        cause,
        message: `Cannot read migrations at ${options.migrationsFolder}`,
      }),
    try: () => migrate(db, options),
  });
  yield* migration;
});
