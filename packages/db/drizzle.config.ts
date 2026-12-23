import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { DatabaseSchema, DatabaseSchemaId } from "@repo/db/schemas";
import { defineConfig } from "drizzle-kit";
import { Config, ConfigProvider, Effect, Redacted, Schema } from "effect";

// Drizzle Kit loads configuration synchronously; runtime IO uses Effect services.
const root = import.meta.dirname;
const { id, schemasDirectory, url } = Effect.runSync(
  Config.all({
    id: Config.schema(DatabaseSchemaId, "DATABASE_SCHEMA"),
    schemasDirectory: Config.String("DATABASE_SCHEMAS_DIRECTORY").pipe(
      Config.withDefault("schemas")
    ),
    url: Config.schema(Schema.Redacted(Schema.String), "DATABASE_URL").pipe(
      Config.withDefault(Redacted.make(""))
    ),
  }).parse(ConfigProvider.fromEnv({ preserveEmptyStrings: true }))
);
const directory = path.resolve(root, schemasDirectory);
const schemas = readdirSync(directory)
  .filter((name) => name.endsWith(".json"))
  .map((name) =>
    Schema.decodeSync(Schema.fromJsonString(DatabaseSchema))(
      readFileSync(path.resolve(directory, name), "utf-8")
    )
  );
const entry = schemas.find((candidate) => candidate.id === id);
if (!entry) {
  throw new Error(`Database schema ${id} is not installed`);
}

export default defineConfig({
  dbCredentials: { url: Redacted.value(url) },
  dialect: "postgresql",
  out: path.resolve(root, entry.migrations),
  schema: entry.schema.map((file) => path.resolve(root, file)),
});
