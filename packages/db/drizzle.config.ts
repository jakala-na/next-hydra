import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { DatabaseSchema, DatabaseSchemaId } from "@repo/db/schemas";
import { defineConfig } from "drizzle-kit";
import { Schema } from "effect";

// Drizzle Kit loads configuration synchronously; runtime IO uses Effect services.
const root = import.meta.dirname;
const id = Schema.decodeUnknownSync(DatabaseSchemaId)(
  process.env.DATABASE_SCHEMA
);
const directory = path.resolve(
  root,
  process.env.DATABASE_SCHEMAS_DIRECTORY ?? "schemas"
);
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
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
  dialect: "postgresql",
  out: path.resolve(root, entry.migrations),
  schema: entry.schema.map((file) => path.resolve(root, file)),
});
