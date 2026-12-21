import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { installMigrationSql } from "@repo/db/generation";
import { DatabaseSchemaError } from "@repo/db/schemas";
import { Effect, FileSystem, Path } from "effect";

describe("package migration installation", () => {
  it.effect(
    "copies SQL without snapshots and preserves installed migration contents",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const directory = yield* fs.makeTempDirectoryScoped();
        const source = path.join(directory, "feature");
        const target = path.join(directory, "db");
        const name = "20261103000000_customers_initial";
        yield* fs.makeDirectory(path.join(source, name), { recursive: true });
        yield* fs.writeFileString(
          path.join(source, name, "migration.sql"),
          "CREATE TABLE customers (id text);"
        );
        yield* fs.writeFileString(
          path.join(source, name, "snapshot.json"),
          "{}"
        );
        yield* installMigrationSql(source, target);
        yield* installMigrationSql(source, target);
        expect(yield* fs.readDirectory(path.join(target, name))).toEqual([
          "migration.sql",
        ]);
        expect(
          yield* fs.readFileString(path.join(target, name, "migration.sql"))
        ).toBe("CREATE TABLE customers (id text);");
        yield* fs.writeFileString(
          path.join(source, name, "migration.sql"),
          "CREATE TABLE customers (id integer);"
        );
        expect(
          yield* installMigrationSql(source, target).pipe(Effect.flip)
        ).toBeInstanceOf(DatabaseSchemaError);
        expect(
          yield* fs.readFileString(path.join(target, name, "migration.sql"))
        ).toBe("CREATE TABLE customers (id text);");
      }).pipe(Effect.provide(NodeServices.layer))
  );
});
