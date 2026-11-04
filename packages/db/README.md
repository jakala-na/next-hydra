# Shared database

`@repo/db` owns the scoped Effect `Database` capability, PostgreSQL pool, Drizzle dependencies and migration commands. It is installed only when a selected recipe needs application-owned SQL storage. It has no dependency on domain packages.

Set the same server-only `DATABASE_URL` in each application that uses the database. `DATABASE_POOL_SIZE` defaults to 5 connections per runtime. Use your database host's authenticated TLS connection URL outside local development. Runtime layers never create tables or run migrations.

## Local development

Install and start a Docker engine with Docker Compose (Docker Desktop or OrbStack), then run these commands from the composed workspace root:

```sh
pnpm --filter @repo/db postgres:up
export DATABASE_URL=postgresql://app:app@127.0.0.1:5432/app
pnpm --filter @repo/db migrate
pnpm --filter @repo/db studio
```

Set the same `DATABASE_URL` in the server environment of every installed application using SQL storage, such as `apps/web/.env.local`, `apps/api/.env.local` and `apps/admin/.env.local`. Use only the applications your composition installed. The shell export above supplies credentials to migration and Studio commands; these commands do not load application env files automatically.

`postgres:up` starts PostgreSQL 17 and waits for its health check. The database is published only on `127.0.0.1`, with development-only user/password/database `app`. Docker stores data in a named volume. The Compose project name derives from the workspace root directory, keeping differently named workspaces separate. If multiple checkouts have the same root name, export a distinct `COMPOSE_PROJECT_NAME` before all their Postgres commands.

If port 5432 is occupied, export `DATABASE_PORT=5433` before `postgres:up` and change the connection URL to `postgresql://app:app@127.0.0.1:5433/app`. Separate simultaneously running databases need different host ports. `DATABASE_PORT` is a Docker setting; applications use `DATABASE_URL`.

```sh
pnpm --filter @repo/db postgres:logs
pnpm --filter @repo/db postgres:down
```

`postgres:down` stops the container and retains the volume. Starting it again preserves the database. Starting Postgres never runs migrations or seeds records.

Studio opens at [local.drizzle.studio](https://local.drizzle.studio), backed by a local server on `127.0.0.1:4983`. It uses `DATABASE_URL` and discovers tables from that database, with no `DATABASE_SCHEMA` selection or dependency on domain packages. Its config is separate from migration generation. Studio can also connect to a hosted development database by changing `DATABASE_URL`. Direct row edits bypass application validation, permissions and workflows. Native provider data, such as commercetools Shopping Lists, stays in that provider.

Pass `--port=4984` to `pnpm --filter @repo/db studio` to run another Studio server. To use a private env file instead of exporting credentials:

```sh
pnpm --filter @repo/db exec node --env-file=/absolute/path/to/.env.local \
  node_modules/drizzle-kit/bin.cjs studio --config=drizzle.studio.config.ts
```

See Drizzle's [local Postgres guide](https://orm.drizzle.team/docs/guides/postgresql-local-setup) and [Studio guide](https://orm.drizzle.team/docs/drizzle-kit-studio).

## Migrations and schemas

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
