import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { DatabaseSchemaError, discoverDatabaseSchemas } from "@repo/db/schemas";
import { Effect, FileSystem, Path } from "effect";

describe("database schema generation configuration", () => {
  it.effect("discovers and validates the installed package schema inputs", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = yield* fs.makeTempDirectoryScoped();
      const config = {
        id: "customers",
        schema: ["../customers/schema.ts"],
        migrations: "../customers/migrations",
      };
      yield* fs.writeFileString(
        path.join(directory, "customers.json"),
        JSON.stringify(config)
      );
      yield* fs.writeFileString(
        path.join(directory, "README.md"),
        "Generation configuration"
      );
      expect(yield* discoverDatabaseSchemas(directory)).toEqual([config]);
      yield* fs.writeFileString(
        path.join(directory, "invalid.json"),
        '{"id":"../wrong"}'
      );
      expect(
        yield* discoverDatabaseSchemas(directory).pipe(Effect.flip)
      ).toBeInstanceOf(DatabaseSchemaError);
    }).pipe(Effect.provide(NodeServices.layer))
  );
  it.effect("rejects ambiguous package identities", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = yield* fs.makeTempDirectoryScoped();
      for (const name of ["first", "second"]) {
        yield* fs.writeFileString(
          path.join(directory, `${name}.json`),
          JSON.stringify({
            id: "customers",
            schema: ["schema.ts"],
            migrations: "migrations",
          })
        );
      }
      expect(
        yield* discoverDatabaseSchemas(directory).pipe(Effect.flip)
      ).toBeInstanceOf(DatabaseSchemaError);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});
