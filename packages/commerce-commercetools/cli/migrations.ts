import { readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import type { ByProjectKeyRequestBuilder } from "@commercetools/platform-sdk";
import { Option, Predicate, Schema } from "effect";

const MIGRATIONS_CONTAINER = "schema-migrations";
const MIGRATION_EXTENSION = /\.ts$/u;
const PAGE_SIZE = 500;

export type Migration = {
  readonly name: string;
  readonly description: string;
  readonly fileName: string;
  readonly key: string;
  readonly up: (apiRoot: ByProjectKeyRequestBuilder) => Promise<void>;
};

const MigrationRecord = Schema.Struct({
  appliedAt: Schema.String,
  appliedBy: Schema.optional(Schema.String),
  version: Schema.optional(Schema.Finite),
});

export type AppliedMigration = {
  readonly appliedAt: string;
  readonly appliedBy?: string;
  readonly key: string;
  readonly version: number;
};

const MigrationModule = Schema.Struct({
  migration: Schema.Struct({
    description: Schema.String,
    name: Schema.String,
    up: Schema.declare((value): value is Migration["up"] =>
      Predicate.isFunction(value)
    ),
  }),
});

export const loadMigrations = async (
  migrationsDirectory: string
): Promise<Migration[]> => {
  const files = await readdir(migrationsDirectory);

  return await Promise.all(
    files
      .filter((file) => file.endsWith(".ts"))
      // oxlint-disable-next-line unicorn/no-array-sort -- This sorts a fresh list, and packages target ES2022.
      .sort()
      .map(async (fileName) => {
        const definition = Schema.decodeUnknownOption(MigrationModule)(
          await import(
            pathToFileURL(path.join(migrationsDirectory, fileName)).href
          )
        );

        if (Option.isNone(definition)) {
          throw new Error(
            `Migration "${fileName}" must export a migration definition`
          );
        }

        return {
          ...definition.value.migration,
          fileName,
          key: fileName.replace(MIGRATION_EXTENSION, ""),
        };
      })
  );
};

export const getAppliedMigrations = async (
  apiRoot: ByProjectKeyRequestBuilder
): Promise<AppliedMigration[]> => {
  const applied: AppliedMigration[] = [];
  let offset = 0;

  while (true) {
    // oxlint-disable-next-line no-await-in-loop -- The size of one page decides whether another follows.
    const response = await apiRoot
      .customObjects()
      .withContainer({ container: MIGRATIONS_CONTAINER })
      .get({
        queryArgs: {
          limit: PAGE_SIZE,
          offset,
          sort: "key asc",
        },
      })
      .execute();

    for (const customObject of response.body.results) {
      const record = Schema.decodeUnknownOption(MigrationRecord)(
        customObject.value
      );

      if (Option.isNone(record)) {
        throw new TypeError(
          `Migration record "${customObject.key}" is invalid. It needs an appliedAt timestamp; appliedBy must be text and version a number.`
        );
      }

      applied.push({
        version: 1,
        ...record.value,
        key: customObject.key,
      });
    }

    if (response.body.results.length < PAGE_SIZE) {
      return applied;
    }

    offset += PAGE_SIZE;
  }
};

export const getPendingMigrations = (
  allMigrations: readonly Migration[],
  appliedMigrations: readonly AppliedMigration[]
): Migration[] => {
  const appliedKeys = new Set(
    appliedMigrations.map((migration) => migration.key)
  );
  return allMigrations.filter((migration) => !appliedKeys.has(migration.key));
};

export const recordMigration = async (
  apiRoot: ByProjectKeyRequestBuilder,
  migrationKey: string
): Promise<void> => {
  await apiRoot
    .customObjects()
    .post({
      body: {
        container: MIGRATIONS_CONTAINER,
        key: migrationKey,
        value: {
          appliedAt: new Date().toISOString(),
          appliedBy: "cli",
          version: 1,
        },
      },
    })
    .execute();
};
