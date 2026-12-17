# Shared database

`@repo/db` owns the scoped Effect `Database` capability, PostgreSQL pool, Drizzle dependencies and migration commands. It is installed only when a selected recipe needs application-owned SQL storage. It has no dependency on domain packages.

Set the same server-only `DATABASE_URL` in each application that uses the database. `DATABASE_POOL_SIZE` defaults to 5 connections per runtime. Use your database host's authenticated TLS connection URL outside local development. Runtime layers never create tables or run migrations.

## Local development

Install and start a Docker engine with Docker Compose (Docker Desktop or OrbStack), then run these commands from the composed workspace root:

```sh
cp packages/db/.env.example packages/db/.env
pnpm --filter @repo/db postgres:up
pnpm --filter @repo/db migrate
pnpm --filter @repo/db studio
```

Migration, generation and Studio commands load `packages/db/.env` using Node's built-in env-file support. The Postgres convenience commands pass that same file explicitly to Docker Compose. Copy the example once, then edit it for your database. Existing shell/deployment variables take precedence. Migration, generation and Studio allow a missing file when the environment supplies the required values. Docker commands require the file; copy the example before running them. Keep this private file out of source control; composition preserves it.

Applications continue to load their own environment through their framework or deployment host. Set the same `DATABASE_URL` in each installed application using SQL storage, such as `apps/web/.env.local`, `apps/api/.env.local` and `apps/admin/.env.local`. The shared database runtime does not load files or select an application's credentials. Use only the applications your composition installed.

`postgres:up` starts PostgreSQL 17 and waits for its health check. The database is published only on `127.0.0.1`, with development-only user/password/database `app`. Docker stores data in a named volume. The Compose project name derives from the workspace root directory, keeping differently named workspaces separate. If multiple checkouts have the same root name, export a distinct `COMPOSE_PROJECT_NAME` before all their Postgres commands.

If port 5432 is occupied, set `DATABASE_PORT=5433` in `packages/db/.env` and change its connection URL to `postgresql://app:app@127.0.0.1:5433/app`. Use that URL in the applications too. Separate simultaneously running databases need different host ports. `DATABASE_PORT` is a Docker setting; applications use `DATABASE_URL`.

```sh
pnpm --filter @repo/db postgres:logs
pnpm --filter @repo/db postgres:down
```

`postgres:down` stops the container and retains the volume. Starting it again preserves the database. Starting Postgres never runs migrations or seeds records.

Studio opens at [local.drizzle.studio](https://local.drizzle.studio), backed by a local server on `127.0.0.1:4983`. It uses `DATABASE_URL` and discovers tables from that database, with no `DATABASE_SCHEMA` selection or dependency on domain packages. Its config is separate from migration generation. Studio can also connect to a hosted development database by changing `DATABASE_URL`. Direct row edits bypass application validation, permissions and workflows. Native provider data, such as commercetools Shopping Lists, stays in that provider.

Pass `--port=4984` to `pnpm --filter @repo/db studio` to run another Studio server. To reuse the web app's environment explicitly instead of keeping a DB-local file, run from the workspace root:

```sh
pnpm --filter @repo/db exec node --env-file=../../apps/web/.env.local cli.ts migrate
pnpm --filter @repo/db exec node --env-file=../../apps/web/.env.local \
  node_modules/drizzle-kit/bin.cjs studio --config=drizzle.studio.config.ts --host=127.0.0.1
```

The env-file path is relative to `packages/db`, where pnpm executes the command. Other files can be selected with an absolute path. DB commands never discover or merge application env files automatically.

See Drizzle's [local Postgres guide](https://orm.drizzle.team/docs/guides/postgresql-local-setup) and [Studio guide](https://orm.drizzle.team/docs/drizzle-kit-studio).

## Deploy to Vercel

1. Provision hosted Postgres in the region your app uses. [Neon in the Vercel Marketplace](https://vercel.com/marketplace/neon) is one option. Connect the database to the Vercel projects that use SQL, or set their environment variables from your existing Postgres host.
2. Set the server-only `DATABASE_URL` for the deployment environment in each project that uses SQL. With Vercel Services, set it on the project that owns those services. Use the host's pooled TLS connection string for the runtime if available. When preview and production use separate databases, apply migrations to each database separately.
3. Run the installed migrations before deploying. Use a direct, unpooled TLS connection when the host supplies one. In a trusted shell or CI job, load it as `DATABASE_URL` from a private environment file and run the migration from the workspace root:

   ```sh
   pnpm --filter @repo/db exec node --env-file=/absolute/path/to/private-db.env cli.ts migrate
   ```

   Node gives an existing shell `DATABASE_URL` precedence over the file. Check that the migration process points to the intended database. Keep the connection string outside Git and logs. Runtime processes expect the schema to be ready when they start.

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
# DATABASE_URL comes from packages/db/.env or the shell/deployment environment.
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

Run shared tests with `pnpm --filter @repo/db test`. Set `TEST_DATABASE_URL` to enable PostgreSQL integration checks; they create and remove an isolated schema. Domain persistence tests use the same test connection variable.
