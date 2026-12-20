import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Predicate } from "effect";
import { z } from "zod";

import type { SchemaMigration } from "../migrations/types";

const scripts = fileURLToPath(
  new URL("../migrations/scripts/", import.meta.url)
);
const pattern =
  /^(?<timestamp>\d{4}-\d{2}-\d{2}-\d{6})-[a-z0-9]+(?:-[a-z0-9]+)*\.ts$/u;
const script = z.object({
  up: z.custom<SchemaMigration>(Predicate.isFunction),
});

export async function discover(directory = scripts) {
  const entries = await readdir(directory);
  const files = entries
    .filter((file) => file.endsWith(".ts"))
    // oxlint-disable-next-line unicorn/no-array-sort -- Sort a fresh list on ES2022.
    .sort();
  const timestamps = new Set<string>();
  return await Promise.all(
    files.map(async (file) => {
      const timestamp = pattern.exec(file)?.groups?.timestamp;
      if (!timestamp || timestamps.has(timestamp)) {
        throw new Error(
          `Expected a unique YYYY-MM-DD-HHMMSS-kebab-case.ts filename. Check ${file}.`
        );
      }
      timestamps.add(timestamp);
      const location = path.join(directory, file);
      const checksum = createHash("sha256")
        .update(await readFile(location))
        .digest("hex");
      return {
        checksum,
        key: file.slice(0, -3),
        load: async () =>
          script.parse(await import(pathToFileURL(location).href)).up,
      };
    })
  );
}
export type Script = Awaited<ReturnType<typeof discover>>[number];

export async function createScript(
  name: string,
  directory = scripts,
  now = new Date()
) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name)) {
    throw new Error("Use a lowercase, kebab-case migration name.");
  }
  const timestamp = now
    .toISOString()
    .slice(0, 19)
    .replace("T", "-")
    .replaceAll(":", "");
  const files = await discover(directory);
  if (files.some((file) => file.key.slice(0, 17) >= timestamp)) {
    throw new Error("Migration timestamp must follow all existing scripts.");
  }
  const file = path.join(directory, `${timestamp}-${name}.ts`);
  await writeFile(
    file,
    `import type { SchemaMigration } from "../types";

export const up: SchemaMigration = (migration, schema) => {
  // Guard against a retry after Contentful saved the change.
  // if (schema.get("article")?.fields.some(field => field.id === "seoTitle")) return;
  // migration.editContentType("article").createField("seoTitle", { name: "SEO title", type: "Symbol" });
  throw new Error("Implement ${name} before running migrations.");
};
`,
    { flag: "wx" }
  );
  return file;
}
