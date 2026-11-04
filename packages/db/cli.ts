import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Database } from "@repo/db";
import { installMigrationSql } from "@repo/db/generation";
import { migrateDatabase } from "@repo/db/migrations";
import {
  DatabaseSchemaError,
  DatabaseSchemaId,
  discoverDatabaseSchemas,
} from "@repo/db/schemas";
import { Console, Effect, FileSystem, Path, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const root = import.meta.dirname;
const schemasDirectory = Flag.String("schemas-directory").pipe(
  Flag.withDefault("schemas")
);
const migrate = Command.make("migrate", {}, () =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const fs = yield* FileSystem.FileSystem;
    const migrationsFolder = path.join(root, "migrations");
    if (!(yield* fs.exists(migrationsFolder))) {
      return yield* Console.log("No database migrations are installed.");
    }
    yield* migrateDatabase({ migrationsFolder }).pipe(
      Effect.provide(Database.layer)
    );
    yield* Console.log("Applied installed database migrations.");
  })
);
const generate = Command.make(
  "generate",
  {
    id: Argument.String("schema"),
    schemasDirectory,
    name: Flag.String("name").pipe(Flag.withDefault("migration")),
  },
  ({ id, schemasDirectory, name }) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const schemas = yield* discoverDatabaseSchemas(
        path.resolve(root, schemasDirectory)
      );
      const entry = schemas.find((entry) => entry.id === id);
      if (!entry) {
        return yield* new DatabaseSchemaError({
          message: `Database schema ${id} is not installed`,
        });
      }
      const migrationName =
        yield* Schema.decodeUnknownEffect(DatabaseSchemaId)(name);
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const handle = yield* spawner.spawn(
        ChildProcess.make(
          "pnpm",
          [
            "exec",
            "drizzle-kit",
            "generate",
            "--config",
            "drizzle.config.ts",
            "--name",
            `${id}_${migrationName}`,
          ],
          {
            cwd: root,
            env: {
              DATABASE_SCHEMA: id,
              DATABASE_SCHEMAS_DIRECTORY: path.resolve(root, schemasDirectory),
            },
            extendEnv: true,
            stderr: "inherit",
            stdin: "inherit",
            stdout: "inherit",
          }
        )
      );
      const code = yield* handle.exitCode;
      if (code !== 0) {
        return yield* new DatabaseSchemaError({
          message: `Migration generation failed for ${id} (exit ${code})`,
        });
      }
      yield* installMigrationSql(
        path.resolve(root, entry.migrations),
        path.join(root, "migrations")
      );
      yield* Console.log(
        `Installed ${id} SQL in db/migrations. Review it before running migrate.`
      );
    })
);
const command = Command.make("db").pipe(
  Command.withSubcommands([migrate, generate])
);
NodeRuntime.runMain(
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    Effect.scoped
  )
);
