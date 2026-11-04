import { NodeServices } from "@effect/platform-node";
import { Database } from "@repo/db";
import { migrateDatabase } from "@repo/db/migrations";
import { sql } from "@repo/db/orm";
import {
  Effect,
  FileSystem,
  Layer,
  ManagedRuntime,
  Path,
  Redacted,
} from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const schema = `db_test_${crypto.randomUUID().replaceAll("-", "")}`;
const runtime = ManagedRuntime.make(
  Layer.merge(
    NodeServices.layer,
    Database.layerWithConfig({
      maxConnections: 2,
      startupParameters: { search_path: schema },
      url: Redacted.make(url ?? "postgres://unused"),
    })
  )
);
suite("shared Postgres migration plumbing", () => {
  beforeAll(async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const db = yield* Database;
        yield* db.execute(sql.raw(`CREATE SCHEMA "${schema}"`));
      })
    );
  });

  afterAll(async () => {
    try {
      await runtime.runPromise(
        Effect.gen(function* () {
          const db = yield* Database;
          yield* db.execute(sql.raw(`DROP SCHEMA "${schema}" CASCADE`));
        })
      );
    } finally {
      await runtime.dispose();
    }
  });

  it("applies newly installed SQL with an older timestamp and records each migration once", async () => {
    await runtime.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const db = yield* Database;
          const root = yield* fs.makeTempDirectoryScoped();
          const options = { migrationsFolder: root, migrationsSchema: schema };
          for (const { name, statement } of [
            {
              name: "20261103000000_orders_initial",
              statement: "CREATE TABLE newer (id text PRIMARY KEY);",
            },
            {
              name: "20261001000000_customers_initial",
              statement: "CREATE TABLE older (id text PRIMARY KEY);",
            },
          ]) {
            const folder = path.join(root, name);
            yield* fs.makeDirectory(folder, { recursive: true });
            yield* fs.writeFileString(
              path.join(folder, "migration.sql"),
              statement
            );
            yield* migrateDatabase(options);
          }
          yield* migrateDatabase(options);
          yield* db.execute(sql`INSERT INTO older VALUES ('test')`);
          yield* db.execute(sql`INSERT INTO newer VALUES ('test')`);
          const rows = yield* db.execute<{ total: number }>(
            sql`SELECT (SELECT count(*) FROM older)::int + (SELECT count(*) FROM newer)::int AS total`
          );
          expect(rows.rows[0]?.total).toBe(2);
          const history = yield* db.execute<{ total: number }>(
            sql.raw(
              `SELECT count(*)::int AS total FROM "${schema}"."__drizzle_migrations"`
            )
          );
          expect(history.rows[0]?.total).toBe(2);
        })
      )
    );
  });
});
