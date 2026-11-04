# Shared database

`@repo/db` owns the scoped Effect `Database` capability, PostgreSQL pool, Drizzle dependencies and migration commands. It is installed only when a selected recipe needs application-owned SQL storage. It has no dependency on domain packages.

Set the same server-only `DATABASE_URL` in each application that uses the database. `DATABASE_POOL_SIZE` defaults to 5 connections per runtime. Use your database host's authenticated TLS connection URL outside local development. Runtime layers never create tables or run migrations.

Domain packages own their tables, queries, codecs, SQL migrations and generation snapshots. They use `Database` from `@repo/db`, Drizzle queries from `@repo/db/orm` and table builders from `@repo/db/pg-core`. Their recipes install SQL into one shared execution directory:

```text
packages/
  company-registration/postgres/
    schema.ts
    migrations/20261103225256_company-registration_initial/
      migration.sql
      snapshot.json
  db/
    schemas/company-registration.json
    migrations/20261103225256_company-registration_initial/
      migration.sql
```

Migration folder names begin with Drizzle's 14-digit timestamp, followed by the owning package and a description. For example, `20261103225256_company-registration_initial`. Keep the timestamp first so Drizzle can parse it. SQL referencing other tables must follow the migrations that create them. Recipes declare feature dependencies; there is no separate migration dependency graph.

Execution reads only `db/migrations`. Drizzle discovers and sorts the SQL folders and records applied migration names in its standard `drizzle.__drizzle_migrations` table. An optional feature installed later can bring migrations with older timestamps: pending migrations are determined by name. Do not rename or edit migrations already applied to a database; generate a new migration instead. Run migration deployment from one process at a time.

From the composed workspace root:

```sh
# Credentials must already be present in the shell or deployment environment.
pnpm --filter @repo/db migrate

# Generate after changing this feature's tables.
pnpm --filter @repo/db generate --name add-contact company-registration
```

Generation reads `db/schemas/<id>.json`. This configuration is only for Drizzle Kit; executing migrations does not read it. For example:

```json
{
  "id": "company-registration",
  "schema": ["../company-registration/postgres/schema.ts"],
  "migrations": "../company-registration/postgres/migrations"
}
```

Paths are relative to `packages/db`. Schema IDs must be unique lowercase slugs. Generation writes SQL and snapshots to the owning package's migration directory, prefixes the migration name with that package ID, then copies SQL into `db/migrations` without copying snapshots. It rejects different contents at an existing migration name. Review generated SQL before running `migrate`. These are explicit commands, never build or startup side effects. Both Turbo tasks disable caching.

For reusable feature authors, add each new SQL and snapshot to the feature recipe's file inventory, with an additional SQL target in `packages/db/migrations`. Run `pnpm registry:sync` and refresh the named workspace. To generate from canonical source, pass `--schemas-directory ../company-registration/postgres` before the schema argument. Keep the owning package's SQL, snapshots and recipe entries as distribution source. Copies in `packages/db/migrations` are local execution output; registry sync excludes that directory from the base `db` inventory, so only the selected feature recipes distribute their migrations. You may remove the local copies after review.

The commands do not load Next.js `.env.local` files automatically. Node's env-file support is available when needed: `pnpm --filter @repo/db exec node --env-file=/absolute/path/to/.env.local cli.ts migrate`.

Run shared tests with `pnpm --filter @repo/db test`. Set `TEST_DATABASE_URL` to enable PostgreSQL integration checks; they create and remove an isolated schema. Domain persistence tests use the same test connection variable.
