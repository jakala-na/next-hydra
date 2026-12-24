# Payload CMS

An embedded Payload 4.0.0-beta.15 provider for Next.js 16.5.3. Supports CMS-only sites and mixed Commerce/Search storefronts. The native editor lives at `/cms`; REST lives at `/api/cms`, GraphQL at `/api/cms/graphql`, and public pages use the existing localized catch-all. Commerce and Search install conditional recipes; omitted capabilities do not add their editor blocks, dependencies or CLI commands.

## Local development

From the repository root, with Node 24.22.3 or newer on the 24.x line, pnpm and Docker running:

```sh
pnpm --filter create-next-hydra compose cms-payload
pnpm --filter create-next-hydra compose cms-payload --check
cd workspaces/cms-payload/apps/cli
pnpm cli cms provision --app-directory ../web --port 5448 --url http://localhost:3018
cd ../web
pnpm dev:app --port 3018
```

The example uses Next directly on the fixed verification port. For Portless development, first obtain the app’s actual URL with `pnpm exec portless get web.cms-payload`, then pass that origin to `cms provision --url`. Keep `PAYLOAD_PUBLIC_URL` and `NEXT_PUBLIC_WEB_URL` aligned with the chosen origin; Brands route records must include its hostname.

Provisioning creates PostgreSQL 17 in an isolated Docker Compose project and named volume, bound to `127.0.0.1:5448`. It generates private application secrets in `apps/web/.env` and bootstrap credentials in `packages/cms-payload/.cache/editorial.env`, both mode 0600. Open `/cms` and use the credentials from that private file. The initial user is an administrator, despite its product-neutral `editor@example.test` address.

Seeding assumes a fresh database and empty media storage. It creates the administrator, uploads, pages, translations and site settings directly; it does not reconcile or preserve existing content. Before reprovisioning, stop the application and recreate its database/volume and `packages/cms-payload/.cache/media` directory, then rerun `cms provision`. Keep the private connection/bootstrap environment files when reusing the same local resource settings. Provisioning does not adopt an existing external application environment as a new Docker installation.

For the maintainer demonstration, use `cms provision --demo`, or `cms seed --demo` after migrating a fresh database with empty media storage. The flag chooses demonstration copy and the template announcement; both modes create starter content from scratch. Ordinary seeding uses product-neutral branding. The starter article fixture mirrors the three Drupal base-recipe articles, including their original local images and the excavator guide's French translation; the body is stored as editable native Lexical content. Seed publication dates are fixed for repeatable demonstrations.

For an external PostgreSQL database, configure the web environment yourself, then use the CLI's shared environment input:

```sh
# Run inside apps/cli. Explicit --env-file values take precedence.
pnpm cli --env-file ../web/.env cms migrate
# Set PAYLOAD_ADMIN_EMAIL and PAYLOAD_ADMIN_PASSWORD for first bootstrap.
pnpm cli --env-file /absolute/path/to/private-bootstrap.env cms seed
```

Migration and seed commands also load `--app-directory`'s `.env` when present. Seed loads the local private editorial file when present; explicitly supplied credentials override it. Bootstrap passwords are not application runtime variables. Native migration creation remains available from the provider package; use a direct database connection where your PostgreSQL pooler requires it.

## Portable content

For an authored profile, point the Web environment at a fresh, empty database and storage location. Run these commands from `apps/cli`. Skip `cms provision` and `cms seed` since both populate the destination. Create the first administrator through Payload's initial setup on a protected instance.

```sh
pnpm cli cms data model
pnpm cli cms data schema
pnpm cli cms data init --directory ./content
pnpm cli cms data validate --directory ./content
pnpm cli cms data setup --directory ./content --plan
pnpm cli cms migrate
pnpm cli cms data setup --directory ./content --state-directory .migrate
```

The model reflects the installed blocks. Validation and planning run offline. For category-backed product collections, supply the Commerce source via `--commerce-directory` and the same migration state used for Commerce. Use trusted profiles and asset sources only. Local API writes bypass access checks and trigger the normal invalidation and optional indexing hooks.

On first import, pages, media and site settings must all be empty. Preserve the private state directory between runs, including the destination marker and migration journal. Use a new state directory for a recreated database. Reruns update changed records by stable source key. Removing an item from the profile does not delete it. Page translations share a slug and article image. Each locale can be published or left in draft independently. Use `/` for the home page. Use the native seed for the separate Brands composition.

## Delivery and editorial behavior

The storefront uses the Local API, with explicit `overrideAccess: false`. Anonymous reads use `user: null` and published-only access rules. Pages and site settings support drafts and versions; media is public website imagery. One Pages collection owns unique lowercase paths across landing pages and articles. Paths are shared across locales; titles, content, navigation and SEO are localized with the installed default-locale fallback. `/cms` and `/api` are reserved. Seed content includes an illustrated homepage, resource center, three complete articles, brand name, navigation, footer and announcement. Commerce compositions also receive an Equipment page with a product collection. The native Pages editor exposes article body fields when `kind` is `article`, and landing-page blocks otherwise. Article pages and cards format publication dates for the reader's locale using UTC calendar days. Featured Articles preserves editorial selection order; Latest Articles sorts by publication date and creation time. Public article collections enforce published-only access, while authenticated previews can include drafts.

Public reads run inside `"use cache"`, use `cacheLife("cms")`, and share the `cms` tag. Cache Components stays enabled. Request headers and Draft Mode are inspected outside the cached functions. Preview requires both a Draft Mode cookie and a currently valid Payload editorial session. Preview reads drafts without entering the shared cache. `/api/draft` derives its destination from the stored document and sets the requested locale cookie; `/api/disable-draft` exits preview. Native live preview saves drafts and refreshes the authenticated iframe after autosave.

The native Payload wrapper supports Cache Components and opts editor modules out of instant navigation. The public site retains the shared application's partial-prefetch behavior. Saved draft/live-preview reads bypass public caches.

REST and GraphQL remain available for integrations and a later transport change. They enforce the same native collection access rules. GraphQL production introspection/playground are disabled and query complexity is bounded. Storefront rendering currently uses the Local API; it has not been rewritten around generated GraphQL operations.

Changes to pages, media and site settings enqueue a cache event in the same PostgreSQL transaction. REST, GraphQL and native admin server functions drain committed events after their top-level operation. With Search installed, the request also schedules one indexing callback after the response. A rollback removes its cache event with the document changes. Expiration happens before event deletion; failed deliveries remain available for retry. The shared `cms` tag lets an operator expire all published reads through the authenticated `/api/revalidate` endpoint. An unrecognized cache event also expires this tag. The separate `/api/cms/revalidate` runner processes queued changes. Published reads track document IDs, selected article IDs (including misses), populated images, and Lexical references. Settings, route misses, latest-article membership and sitemaps have separate tags. Edits expire dependents across locales because fallback values can be shared. Reads exceeding the tag limit skip persistence. The hooks await the enqueue with the original [Payload transaction request](https://payloadcms.com/docs/database/transactions). The committed runner uses [immediate expiration](https://nextjs.org/docs/messages/revalidate-tag-single-arg) so the next reader fetches fresh data. Page events also expire current and previous paths in every installed locale, targeting next-intl’s internal destinations.

SDK writes outside Next.js (seeds, imports and maintenance scripts) leave committed events for a protected runner. Call `GET /api/cms/revalidate` with `Authorization: Bearer <CMS_REVALIDATION_SECRET>` after such writes to process pending changes. Each call processes at most 100 cache events and 100 localized search records; repeat while `remaining` is true. A concurrent Search worker also reports remaining work. No scheduler is installed automatically. Vercel Cron sends `CRON_SECRET` as a bearer token. The runner accepts that secret when `CMS_REVALIDATION_SECRET` is unset. If both are configured, use the same value.

## Optional Commerce and Search

`cms-payload-commerce` adds the Product Collection editor block and renderer, using the selected Commerce core to resolve category IDs and stream products. An empty category selects the full catalog. `cms-payload-search` adds the shared Resource projection, private Search Entries collection, Algolia Content writer and `cms search` commands. The complete named workspace is `storefront-payload` (Web 3038, API 3039, admin 3040, PostgreSQL 5458); `cms-payload` remains CMS-only.

The Search plugin in `search/plugin.ts` uses `contentSearchPlugin({ collections: ["pages"] })`. Only Pages has a public search mapping. Media changes refresh referencing pages. Users, settings and internal collections stay out of Search. Both published landing pages and articles are included by default. For articles alone use `contentSearchPlugin({ collections: ["pages"], pageKinds: ["article"] })`. Run `cms search reindex` after changing kinds to remove stale hits.

On eligible pages the plugin adds **Include in internal search** to the editor sidebar. Each translation starts checked. Uncheck it and publish to remove that translation from site search. Check it and publish again to restore it. Drafts leave published results unchanged. The page stays public, with its sitemap and robots settings unchanged. Reindex and prune respect the published choice.

Set `collections: []` to pause indexing. This keeps the tracker schema and existing search results, disables search hooks and admin controls, and pauses index, reindex and prune. The explicit `cms search clear` command remains available. Reindex after resuming.

Each published translation has an Algolia object ID of `pages:<id>:<locale>` in the site's dedicated Content index. The shared `contentCard` holds display fields. Locale filters use `locales` and body matches use `searchText`. Locale fallback matches public delivery, but a locale must itself be published. The optional `cms-payload-search` recipe installs a Payload plugin, its generated collection migration, a dashboard panel and the Search CLI. Run `cms migrate` before writing content. Use `cms search reindex` after installation or changing Algolia applications or indices.

The plugin registers a hidden `search-entries` collection. Direct CRUD, REST endpoints and GraphQL access are disabled. Each editorial write upserts one document per affected destination, page and locale in the original Payload transaction. The document stores delivery state and a fingerprint. Its scalar page ID survives deletion without a live relationship. The request collects unique page IDs. One Next.js `after()` callback reads committed pending rows and fetches public content. Media changes target pages whose search card uses the asset. Deletion captures the references before PostgreSQL clears them. Unpublishing or deleting a page retains its identity until Algolia confirms removal.

Admin reads use Payload’s Local API. Delivery uses the collection adapter’s atomic conditional updates, following Payload’s upload session lease pattern. A worker can claim an entry for up to five minutes. They release the database connection during remote calls, skip unchanged projections using fingerprints and acknowledge only the claimed revision. A newer edit stays pending. Oversized records are marked failed individually. Provider failures record a sanitized error for the affected batch. A terminated worker’s rows become eligible after the claim expires. External Local API callers can run `cms search index` after commit or use the protected runner. Portable imports run indexing after successful setup.

The Search indexing widget shows tracker counts and the last successful indexing time on the administrator dashboard. Administrators with a saved layout can add it through Payload’s dashboard editor. Open **Tools → Search indexing** (`/cms/search-index`) to filter the tracker by title or status, inspect translations, index pending changes, retry failures or rebuild all or selected pages. The list shows 25 pages at a time, prioritizing failed and pending entries. A page reindex includes all installed locales. Open an entry to preview its current published content using the storefront’s search result card. The status comes from the local tracker and the preview reads Payload. Neither operation checks the live Algolia inventory. Only administrators can access the underlying GET and POST endpoints at `/api/cms/search-index`.

The provider converts published Lexical article bodies and authored landing blocks to plain text. It indexes this in `searchText` without returning the body to the Search UI. The default serialized record limit is 10,000 bytes. Set `ALGOLIA_MAX_RECORD_BYTES` consistently in Web and CLI. Required card fields take priority, followed by summary, alt text and body. Oversized required fields fail the batch for retry. Reapply Search settings and run `cms search reindex` when enabling body search on an existing index.

Provision Search through the existing CLI with an isolated index namespace and the deployment locales, using the same destination flags as Drupal. Supply the required Algolia bootstrap and Commerce connector credentials. The CMS handoff instructs you to install the generated Content write key and index name in Web. Bootstrap/admin keys stay out of Web runtime credentials.

```sh
# Inside the composed apps/cli. The shared Search command provisions Product,
# Content and Query Suggestions infrastructure; use your own isolated namespace.
pnpm cli --env-file /absolute/path/to/private-bootstrap.env search provision \
  --locale en-US --locale fr-FR --index-prefix editorial-demo \
  --store local --output /absolute/path/to/private-search-runtime.env
# Merge the generated runtime settings into Web's private environment, then:
pnpm cli --env-file ../web/.env cms search reindex
# Inspect tracker counts and process pending and failed records
pnpm cli --env-file ../web/.env cms search status
pnpm cli --env-file ../web/.env cms search index
# Preview orphan cleanup or removal of page search records:
pnpm cli --env-file ../web/.env cms search prune --dry-run
pnpm cli --env-file ../web/.env cms search clear --dry-run
```

Web needs `ALGOLIA_APPLICATION_ID`, `ALGOLIA_SEARCH_API_KEY`, `ALGOLIA_CONTENT_WRITE_API_KEY` and the matching `ALGOLIA_INDEX_PREFIX` / `ALGOLIA_CONTENT_INDEX_NAME`. The Content key grants browse/upsert/delete only on the selected Content index; public Search keys remain search-only. Existing Payload keys must be reconciled by rerunning `search provision` to add browse access before using reindex/prune/clear. The shared Search provisioner owns settings and ACLs. `cms search reindex` reconciles published records and the destination inventory. It never resaves entries, changes publication dates or creates editorial versions. All commands use Effect CLI; the environment-isolated job uses an Effect scoped program that releases Payload on success or failure. `cms search index` processes pending and failed records. `cms search prune` repairs missed deletions without requiring their original events; `cms search clear` removes page records while preserving unrelated records and index settings. Hooks remain active after clearing.

Reindex bypasses fingerprints and prunes orphan records. Reindex, prune and clear accept repeatable `--id <page-id>`. Prune and clear support `--dry-run`. Clear resets tracking for the selected scope, including pending and failed work. Run reindex to restore all published records. Schedule destructive maintenance during a quiet period. Inventory scans retain only object IDs before deletion. For large sites, prefer the CLI with `--batch-size` (1–1000, default 100) because Admin actions are limited by the hosting request timeout.

The protected runner returns HTTP 503 on Search delivery failure. Background delivery only selects pending records. After correcting a failure, use **Retry failed** in the editor or run `cms search index`. Cache expiration runs independently. Resource seeding uses one curated collection on `/resources`; `/articles` separately demonstrates the automatic Latest Articles collection.

Native types and migration snapshots are generated from canonical source with all integrations selected. The shipped types describe that full schema. Regenerate types locally to restrict them to the installed collections. Shared native migrations contain the tables for optional Payload fields. Only the Search recipe installs the generated migrations and snapshots for Search Entries and the page visibility field. CMS-only compositions omit the corresponding native fields, collections and integration code. Do not create a new native migration from a reduced composition: it could propose dropping optional tables. Generate schema migrations with every optional integration and every shipped locale enabled, review them, then apply them explicitly to each database before releasing compatible code.

## PostgreSQL, storage and Vercel

Schema push, automatic database creation and automatic type/import-map regeneration are disabled. The initial migration and native generated types/import map are checked in. Apply migrations explicitly before a compatible application release; ordinary composition and startup do not migrate or seed. The runtime pool is bounded to five connections per process. Use a pooled managed PostgreSQL URL with verified TLS for serverless runtime, and a separate direct connection for migration tooling when required. Preview deployments need their own database or intentional isolated database branch and storage store/bucket. Keep database and function regions close.

Set `PAYLOAD_PUBLIC_URL` and `NEXT_PUBLIC_WEB_URL` to the same stable HTTPS origin. Provide a PostgreSQL connection, a random `PAYLOAD_SECRET` of at least 32 characters, and `CMS_REVALIDATION_SECRET`. On Vercel, choose cloud storage explicitly; configuration rejects `PAYLOAD_STORAGE=local`.

| Storage | Configuration | Notes |
| --- | --- | --- |
| Local | `PAYLOAD_STORAGE=local` | Docker development only; files live in the provider's ignored `.cache/media` directory. |
| Vercel Blob | `PAYLOAD_STORAGE=vercel-blob`, `BLOB_READ_WRITE_TOKEN` | Native adapter with direct client uploads and Payload-managed unique object paths. Public website assets; document drafts do not make asset URLs private. |
| S3 | `PAYLOAD_STORAGE=s3`, `S3_BUCKET`, `S3_REGION`, optional `S3_ENDPOINT` and `S3_FORCE_PATH_STYLE=true`, paired `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` or runtime credential chain | Native adapter with direct client uploads. Configure bucket CORS for the editor origin and signed upload methods. Media access is currently public through Payload. |

Storage adapters are registered through the top-level `storage` configuration. Blob random suffixes are disabled as required by v4. Its client upload handler is declared in `admin.dependencies`, keeping native import-map generation complete even when cloud storage is disabled locally. The Sharp transformer generates the 800px `card` variant; Payload v4 also tracks original-file metadata. Versions and authorship remain explicitly disabled on service, user, media and brand-routing collections, while Pages and Site Settings retain drafts and authenticated-only version history. Images are limited to image MIME types, include localized alt text and an 800px card variant, and render through Next image optimization. Cloud direct-upload processing, files over Vercel's request limit, replacement/deletion and bucket CORS still require verification against the real cloud store. Private assets, orphan cleanup and a production email/password-recovery adapter are later operations work.

### Vercel demo checklist

1. Set the Web project Root Directory to `workspaces/cms-payload/apps/web`. Enable outside-root source access and Node 24. Its app-local `vercel.json` composes and installs the workspace, then builds Web through Turbo. Keep preview and initial production access protected during bootstrap.
2. Connect [Neon via Vercel Marketplace](https://neon.com/docs/guides/neon-managed-vercel-integration). Web, seed and import use pooled `DATABASE_URL`. The `cms migrate` command prefers direct `DATABASE_URL_UNPOOLED`. Leave `DATABASE_URI` unset for Marketplace. An explicit `DATABASE_URI` selects a separate connection pair with optional `DATABASE_URI_UNPOOLED`. Provide one complete pair per environment. Check the target branch before migrating.
3. Set `PAYLOAD_STORAGE=s3`, the bucket, region, credential pair and any custom endpoint from the table above. Use a dedicated bucket per deployment environment and grant the server read, write and delete access. Configure [Payload direct uploads](https://payloadcms.com/docs/upload/storage-adapters) with bucket CORS for the exact editor origin and the provider's signed upload methods and headers.
4. Configure the two public origins and secrets above, plus the installed Web integrations. Use private CLI configuration matching the deployment. Run `cms migrate` once, then `cms seed --demo` with private admin credentials for the fresh demo. For portable data use the alternative import flow above. Keep admin bootstrap credentials out of Web. Deploy after bootstrap. Preview branches also need the correct schema before build.
5. Schedule authenticated retries against `/api/cms/revalidate` using [Vercel Cron](https://vercel.com/docs/cron-jobs/manage-cron-jobs) or a separate scheduler. Confirm an unauthenticated request returns 401. Check login, public and draft views, upload and replacement, article publication, related page refresh and sitemap changes before opening access. A local Docker provision does not create cloud resources.

The initial provider was verified locally with Docker PostgreSQL and a production Cache Components build. Cloud deployment, direct cloud uploads and email recovery still require acceptance testing. See the named storefront README for the latest mixed-workspace verification status.

## Verification and source ownership

After changing canonical source, refresh and check composition before application verification. Provider unit/contract tests run from source; application checks run in the checked named workspace.

```sh
pnpm --filter @repo/cms-payload test
pnpm --filter @repo/cms-payload typecheck
pnpm registry:check
pnpm test:environment
pnpm --filter create-next-hydra compose cms-payload
pnpm --filter create-next-hydra compose cms-payload --check
pnpm --dir workspaces/cms-payload typecheck
pnpm --dir workspaces/cms-payload --filter web build
```

Verify native editing, upload drawers, saved preview, live preview, locale-specific publishing and public cache invalidation against that server. One-off HTTP/database verification scripts are maintainer research and are not installed into customer projects. Source contract tests cover Search delivery and maintenance behavior; the composition suite covers independent Search selection and Brands constraints.

Regenerate native types/import map after configuration changes and reconcile outputs into canonical source. `scripts/normalize-import-map.ts` supplies the portable `ImportMap` annotation missing from the native generator. The native `generate:importmap` command builds the shared base map without optional plugins. Each recipe contributes its own components separately, including `searchAdminMap` for Search. Keep provider and Web on the same TypeScript/React peer versions to avoid duplicate native editor contexts.

## Payload v4 beta baseline

This integration pins matching `4.0.0-beta.15` packages, Next.js16.5.3, Node24.22.3+ on the24.x line and React19.3.1. Payload4 remains a prerelease as of December23,2026. The workspace uses main's native TypeScript7.1.2 and Effect4.2.1 toolchain. No Payload-specific JavaScript compiler fallback is installed. See the [versioned upgrade guide](https://github.com/payloadcms/payload/blob/v4.0.0-beta.15/docs/migration-guide/v4.mdx).

The fresh schemas include native array/block physical IDs and public row UUIDs, expanded auth-session metadata, file transform/stored metadata and cloud upload sessions. They were generated with cloud client uploads enabled and the union of the shipped editorial and Commerce locale profiles (including Canadian English/French); local configurations use a subset of that baseline. Native generated SDK locale types reference the installed i18n Locale, rather than freezing the maintainer profile into every customer. PostgreSQL migrations also encode installed locales. After customizing localization, generate/review the corresponding native migration before provisioning or serving that profile.

The v4 schema history is a fresh initial baseline, not an upgrade path for the previous WIP databases. Recreate the local editorial database/volume, then run `cms provision` to migrate and seed from scratch. Do not apply this initial migration over a database initialized by the earlier v3 implementation. This reset is intentional for the zero-user prototype. CMS commands remain in the existing Effect CLI.

Public Local API reads continue to pass `overrideAccess: false`; trusted provisioning and queue work explicitly bypass access. Historical page/settings versions require a current editorial session. The v4 editor defaults publication to the active locale; use its Publish all locales action when appropriate. Publication status is locale-specific, so field fallback alone does not publish another locale. Starter pages explicitly populate and publish each supported locale, using curated translations when available and English starter content otherwise. Public caching still uses Cache Components with request/preview context outside cached functions. Partial prefetching follows the shared application configuration.
