# @repo/commerce-commercetools

The Commercetools implementation of the provider-neutral Services owned by `@repo/commerce-core`, plus Commercetools administration tooling. Provider code depends on the contracts; the application selects storefront, buying-context and checkout packages.

Applications import only the package's explicit capability Layers, environment keys, or CLI command factory. REST and GraphQL clients, provider queries, resource versions, schema assets, migrations, and generators are private implementation details.

## Configuration

Copy `.env.example` into the application or command environment and provide all five server-only values:

```bash
COMMERCETOOLS_PROJECT_KEY=your-project-key
COMMERCETOOLS_CLIENT_ID=your-client-id
COMMERCETOOLS_CLIENT_SECRET=your-client-secret
COMMERCETOOLS_SCOPE=manage_project:your-project-key
COMMERCETOOLS_REGION=us-central1.gcp
```

Application T3 Env roots extend `@repo/commerce-commercetools/keys` for eager startup validation. Provider Layers use `CommercetoolsConfig.layer` to validate the same contract when their Effect graph is constructed.

Web and API import their application environment from `next.config.ts`, so the T3 Env contract is evaluated during `next dev` and `next build` rather than on the first commerce request. The CLI validates the same contract after loading its command environment.

## Supported exports

- `provider` selects the named Web capability Layers.
- `cart`, `commerce-accounts`, `address-book`, and `product` provide individual commerce capability Layers.
- `versioned-store` and `registration` provide application composition Layers.
- `config` and `keys` expose the provider configuration contracts.
- `cli` exposes the `commerce` administration command factory.

Raw clients, schemas, migrations, and generators are intentionally not package exports.

## Schema and migration tooling

Run the commands from the installed workspace root. pnpm runs the CLI in `apps/cli`, so relative environment-file and output paths below resolve there:

```bash
pnpm --filter cli cli --env-file .env.bootstrap.local commerce project provision --output .env.runtime.local
pnpm --filter cli cli --env-file .env.runtime.local commerce project seed
pnpm --filter cli cli commerce schema export
pnpm --filter cli cli commerce types generate
pnpm --filter cli cli commerce migrate plan
pnpm --filter cli cli commerce migrate
```

Project provisioning reads a manually-created bootstrap API Client from the standard `CTP_*` variables, including its auth/API URLs and scopes. It verifies the client can manage project settings and API clients, activates Product Search, waits for indexing readiness, creates the application runtime scopes (including `view_published_products`), applies pending migrations, and publishes the application's `COMMERCETOOLS_*` runtime credentials before deleting the bootstrap client. The default local store exclusively creates and verifies a new `0600` dotenv file; existing files are never overwritten. `--store vercel` publishes to every required linked application project after checking all links, selected environments, access, and key conflicts. Existing assignments fail by default; `--overwrite` explicitly upserts only the exact runtime manifest in the selected targets, which supports replacing an expired demo without touching unrelated variables. Vercel publication requires a new deployment. Ambiguous overwrite responses are retried in-process with the same values. After a partial or unknown publication failure, the runtime client is preserved because a Vercel project may reference it; a fresh `--overwrite` provisioning run creates replacement credentials and converges every selected target, potentially leaving the earlier client for manual cleanup.

Schema export writes raw Product Types and Custom Types under `schema/`. Type generation writes provider-private Custom Field helpers under `custom-fields/` and intentionally regenerates the provider-neutral Product Attribute Effect Schemas at `packages/commerce-core/product/generated/attributes.ts`.

Migrations and their tracking implementation live under `migrations/`; see [`migrations/README.md`](migrations/README.md) for the operational workflow.

Synchronize the provider GraphQL schema and gql.tada declarations with:

```bash
pnpm --filter @repo/commerce-commercetools generate
```

## Customer accounts

The `customerProfilesLayer` capability creates externally authenticated Customers or updates the Customer already linked to the same authentication identity. Email alone cannot claim an existing Customer. New Customers registered for B2C purchasing are created without a Business Unit or an email-verification assertion.

The Address Book capability resolves Customer ownership for B2C principals and the existing associate/Business Unit scope for company principals. Both use canonical address references and versioned write reconciliation. B2C enrollment is stored in the `customer-personal-accounts` Custom Object container (the existing runtime custom-object scopes cover it); no Custom Type migration is required. This enrollment prevents company-member retirement from deleting a Customer that is also enrolled for B2C purchasing.

## Validation

```bash
pnpm --filter @repo/commerce-commercetools typecheck
pnpm --filter @repo/commerce-commercetools test
pnpm boundaries
```

Unit tests exclude the registration live suite. With the required provider credentials supplied to the process, run it separately:

```sh
pnpm exec turbo run test:live --filter=@repo/commerce-commercetools
```

The live task enables `COMMERCETOOLS_LIVE_TESTS=1` and disables Turbo caching so each invocation exercises the provider. It is separate from application build dependencies. The repository boundary task runs Biome to restrict imports of this package to application environment, Layer-composition, and CLI tooling roots, then checks which package manifests may declare the provider dependency.

## Complete Checkout alternative

The `commerce-commercetools-checkout` Add-on installs provider-owned Complete Checkout for B2C and guests instead of the default application-managed checkout. Sessions, SDK UI and verified receipts live in `checkout/`; application templates select the provider Layers. See [configuration and behavior](checkout/README.md).
