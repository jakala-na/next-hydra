# @repo/company-registration

Company access requests, approval/rejection, invitation lifecycle and company onboarding. This package was previously named `@repo/registration`; the narrower name makes its company-specific workflow explicit. Personal registration belongs to `@repo/commerce-b2c`.

The package owns company registration fields, validation, form UI, review and provisioning programs. Its `registration` entry point supplies `CompanyRegistrationPage` and the form/schema types used by an application. Authentication and commerce implementations remain application-selected Layers.

The `commerce-registration-company-web` recipe installs the company route, approval receipt and application action/HTTP wiring. Its route is rendered from the Commerce Core-owned shared registration template, binding the package page directly to the existing application submit action. The `commerce-registration-blended-web` recipe combines company and personal registration and supplies links between them. Templates contain route wiring; they do not define required fields or approval policy.

The form at `/register` calls a Server Action that posts to `/api/storefront/registrations`. The API starts the workflow and the website sends the applicant to `/register/awaiting-approval`. Standalone Admin and Merchant Center use `/api/admin/registrations` to list and review applications, approve or reject them, and revoke invitations. Both routes run in `apps/api` so the same deployment can resume the workflow.

```sh
pnpm --filter @repo/company-registration test
pnpm --filter @repo/company-registration typecheck
```

## Persistence

`Registrations` provides lookup, listing and lifecycle transitions through one Effect capability. `Invitations` owns company invitations and registration invitation delivery correlation. Auth adapters send native invitations; commerce adapters own native memberships. Reads and lifecycle changes share these capabilities rather than separate persistence services.

Commercetools uses its native versioned Custom Objects. Shopify B2B selects the optional `company-registration-postgres` recipe, supplied by this package. Other providers can select the same recipe. The base package and commercetools compositions do not install the Postgres adapter or the shared `db` package. The optional recipe installs `db`, which owns the database driver, pool, credentials and migration tooling.

The recipe requires `DATABASE_URL` in both the API and storefront server environments, pointing to the same database. `DATABASE_POOL_SIZE` defaults to 5 connections per runtime. Use the database host's authenticated TLS connection URL outside local development. Keep these variables server-only.

Apply the checked-in migrations before starting those applications:

```sh
DATABASE_URL='postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require' \
  pnpm --filter @repo/db migrate
```

Run this from the composed workspace root. Database credentials can also be supplied by your shell or deployment environment. The command does not load Next.js `.env.local` files automatically. The recipe installs SQL into `packages/db/migrations` for Drizzle's standard shared history, while this package retains its tables and generation snapshots. Subsequent schema changes use `pnpm --filter @repo/db generate --name describe-change company-registration`; the command copies generated SQL into the shared migration directory. Inspect and apply it before deploying the corresponding runtime change. Requests never create or migrate tables.

Tables contain queryable registration fields and invitation intent, recipients, roles, actors and delivery references. Domain codecs validate reads. Writes use conditional revisions; duplicate submission checks and inserts share a serializable transaction. No full-registration JSON blob or recovery-history table is used. Existing Shopify Shop-metafield registration data is not copied automatically.

Maintainers can run the Postgres contract tests against an isolated test database by setting `TEST_DATABASE_URL` and running `pnpm --filter @repo/company-registration test`. The suite creates and removes its own schema. Those tests are installed only with the Postgres recipe.
