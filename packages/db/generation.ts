import { DatabaseSchemaError } from "@repo/db/schemas";
import { Effect, FileSystem, Path } from "effect";

/** Keep package snapshots local; only SQL belongs in the shared execution directory. */
export const installMigrationSql = Effect.fn("Database.installMigrationSql")(
  function* (source: string, destination: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(destination, { recursive: true });
    for (const name of yield* fs.readDirectory(source)) {
      const sql = path.join(source, name, "migration.sql");
      if (!(yield* fs.exists(sql))) {
        continue;
      }
      const target = path.join(destination, name, "migration.sql");
      const content = yield* fs.readFileString(sql);
      if (yield* fs.exists(target)) {
        if ((yield* fs.readFileString(target)) !== content) {
          return yield* new DatabaseSchemaError({
            message: `Migration ${name} differs from its installed SQL; restore it and generate a new migration`,
          });
        }
        continue;
      }
      yield* fs.makeDirectory(path.dirname(target), { recursive: true });
      yield* fs.writeFileString(target, content);
    }
  }
);
