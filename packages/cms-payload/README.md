# Payload CMS

An embedded Payload 4.0.0-beta.15 provider for Next.js 16.5.3. Supports CMS-only sites and mixed Commerce/Search storefronts. The native editor lives at `/cms`; REST lives at `/api/cms`, GraphQL at `/api/cms/graphql`, and public pages use the existing localized catch-all. Commerce and Search install conditional recipes; omitted capabilities do not add their editor blocks, dependencies or CLI commands.

## Local development

From the repository root, with Node 24.22.3 or newer on the 24.x line, pnpm and Docker running:

```sh
pnpm --filter create-next-hydra compose cms-payload
pnpm --filter create-next-hydra compose cms-payload --check
cd workspaces/cms-payload/apps/cli
pnpm cli cms provision --local --app-directory ../web --port 5448 --url http://localhost:3018
cd ../web
pnpm dev:app --port 3018
```

The example uses Next directly on the fixed verification port. For Portless development, first obtain the app’s actual URL with `pnpm exec portless get web.cms-payload`, then pass that origin to `cms provision --local --url`. Keep `PAYLOAD_PUBLIC_URL` and `NEXT_PUBLIC_WEB_URL` aligned with the chosen origin; Brands route records must include its hostname.

Provisioning creates PostgreSQL 17 in an isolated Docker Compose project and named volume, bound to `127.0.0.1:5448`. It generates private application secrets in `apps/web/.env` and bootstrap credentials in `packages/cms-payload/.cache/editorial.env`, both mode 0600. Open `/cms` and use the credentials from that private file. The initial user is an administrator, despite its product-neutral `editor@example.test` address.

## Hosted installation

Connect an empty PostgreSQL database and empty media storage first. From `apps/cli`, provision the configured site in one step.

```sh
pnpm cli --env-file /absolute/path/to/bootstrap.env cms provision
```

Confirm the displayed database and migration hosts before installation. Use `--yes` for unattended provisioning. Keep pooled and direct connections in the same source. An explicit file containing connection settings takes precedence over shell database aliases.

Supply the complete settings through the private CLI file or process environment. Hosted provisioning ignores local Web and Docker files. Include `DATABASE_URL` and, for Neon, `DATABASE_URL_UNPOOLED`, the site's `PAYLOAD_PUBLIC_URL`, `PAYLOAD_SECRET` (at least 32 characters), `PAYLOAD_STORAGE` and the matching storage settings below. Add `PAYLOAD_ADMIN_EMAIL` and `PAYLOAD_ADMIN_PASSWORD` only to the private bootstrap environment. Keep them out of Web. Provisioning applies schema migrations, creates the initial administrator and imports the content. It does not create cloud resources or deploy the application. For later schema changes use `cms migrate`.

## Starter content and updates

Local and hosted installations use the same tracked `cms data` importer. Both `cms provision` and `cms data setup` read the JSON files and media in `packages/cms-payload/starter` by default. Use `cms data setup --plan` to inspect them offline. Pass `--directory` to either command to use custom files. The starter provides a hero, a resource center, a listing, three illustrated guides with localized alt text and fixed publication dates, navigation and an announcement. The storefront recipe adds a link to `/products` and a Product Collection between the hero and featured guides. Provision the Commerce catalog separately.

To customize the starter before installing, export the profile and its media, edit the files and check them offline. Run these examples from `apps/cli`.

```sh
pnpm cli cms data init --directory ./content
pnpm cli cms data validate --directory ./content
pnpm cli cms data setup --directory ./content --plan
pnpm cli cms provision --local --directory ./content --state-directory .migrate
```

For a hosted install, replace the last command with `pnpm cli --env-file /absolute/path/to/bootstrap.env cms provision --directory ./content --state-directory .migrate`. The Brands add-on installs its own tenant content and does not accept `--directory`.

After installation, apply profile edits with `pnpm cli cms data setup --directory ./content --state-directory .migrate`. If you installed the starter, export it with `cms data init --directory ./content` before editing. For hosted updates pass the matching runtime settings with `--env-file`. Migration and update commands can also read the local Web environment. Supply `--commerce-directory` and the corresponding Commerce migration state for category references. Use trusted profiles and asset sources only. Local API writes bypass access checks. With Search installed, provisioning and content updates leave records pending until the application ID and Content writer key are configured. Configure the writer and run `cms search reindex`.

Provisioning requires a fresh destination. A failed installation can leave partial state. Inspect the reported error and repair the project in place or start with a new database, media storage and migration state. For an initial import the pages, media and site settings collections must be empty. Keep the private state directory, including its destination marker and migration journal. Reruns update changed records by stable key. Removing an item from the profile leaves its destination record intact. Translations share a path, article image and publication date. Each locale may be published or left in draft independently. Use `/` for the homepage.

To restart locally from scratch, stop Web, recreate the database volume and empty `packages/cms-payload/.cache/media`. Use a new state directory for the recreated database. Keep the generated private environment files and use the same port and origin.

## Delivery and editorial behavior

The storefront uses the Local API, with explicit `overrideAccess: false`. Anonymous reads use `user: null` and published-only access rules. Pages and site settings support drafts and versions; media is public website imagery. One Pages collection owns unique lowercase paths across landing pages and articles. Paths are shared across locales; titles, content, navigation and SEO are localized with the installed default-locale fallback. `/cms` and `/api` are reserved. The native Pages editor exposes article body fields when `kind` is `article`, and landing-page blocks otherwise. Article pages and cards format publication dates for the reader's locale using UTC calendar days. Featured Articles preserves editorial selection order; Latest Articles sorts by publication date and creation time. Public article collections enforce published-only access, while authenticated previews can include drafts.

Public reads run inside `"use cache"`, use `cacheLife("cms")`, and share the `cms` tag. Cache Components stays enabled. Request headers and Draft Mode are inspected outside the cached functions. Preview requires both a Draft Mode cookie and a currently valid Payload editorial session. Preview reads drafts without entering the shared cache. `/api/draft` derives its destination from the stored document and sets the requested locale cookie; `/api/disable-draft` exits preview. Native live preview saves drafts and refreshes the authenticated iframe after autosave.

The native Payload wrapper supports Cache Components and opts editor modules out of instant navigation. The storefront keeps the shared partial prefetching setting. Saved draft/live-preview reads bypass public caches.

REST and GraphQL remain available for integrations and a later transport change. They enforce the same native collection access rules. GraphQL production introspection/playground are disabled and query complexity is bounded. Storefront rendering currently uses the Local API; it has not been rewritten around generated GraphQL operations.

[payload-cache](https://github.com/BarakChamo/payload-cache/tree/v0.8.1) tracks Pages, Media and Site Settings. Its `read.tag` option tags Local API queries inside Cache Components, including slug lookups that returned no page, selected articles, populated images and sitemap queries. Large reads can fall back to collection tags. Keep `cacheLife("cms")` and the shared `cms` tag on every published cache scope for time-based refresh and explicit bulk expiration.

The plugin compares public snapshots during writes and sends affected tags to Next.js. Both edits and withdrawals expire immediately. The default transport repeats expiration after two seconds to cover renders that started before the write. Draft-only saves and autosaves leave public content and Search alone. The pnpm patch for 0.8.1 checks Payload’s effective draft flag before skipping autosaves. When upgrading, verify that a public media edit with `autosave=true` still expires its references. The plugin's status and purge endpoints under `/api/cms/payload-cache` require an administrator. The dashboard panel is disabled.

Next.js route handlers and server actions get cache invalidation automatically. If Search is installed, wrap custom Local API writes in `withSearchDelivery` from `@repo/cms/lib/search-delivery` to schedule indexing after the request. The included REST, GraphQL and editor handlers already do this.

Provisioning and profile imports skip per-write cache work. For imports into a running site, use `cms data setup --revalidate` with the database URL, `PAYLOAD_PUBLIC_URL` and `REVALIDATION_SECRET` (at least 32 characters) together in the Web app’s `.env` or together in the CLI environment. Use HTTPS outside local development. Cache expiration and Search delivery run independently, even after a partial import. For external scripts, send an authenticated `POST /api/revalidate` with `Authorization: Bearer <REVALIDATION_SECRET>` and JSON `{"tags":["cms"]}` after commit. A process outside Next.js cannot expire the storefront cache directly.

## Optional Commerce and Search

`cms-payload-commerce` adds the Product Collection editor block and renderer, using the selected Commerce core to resolve category IDs and stream products. An empty category selects the full catalog. `cms-payload-search` adds the shared Resource projection, private Search Entries collection, Algolia Content writer and `cms search` commands. The complete named workspace is `storefront-payload` (Web 3038, API 3039, admin 3040, PostgreSQL 5458); `cms-payload` remains CMS-only.

The Search plugin in `search/plugin.ts` uses `contentSearchPlugin({ collections: ["pages"] })`. Only Pages has a public search mapping. Media changes refresh referencing pages. Users, settings and internal collections stay out of Search. Both published landing pages and articles are included by default. For articles alone use `contentSearchPlugin({ collections: ["pages"], pageKinds: ["article"] })`. Run `cms search reindex` after changing kinds to remove stale hits.

On eligible pages the plugin adds **Include in internal search** to the editor sidebar. Each translation starts checked. Uncheck it and publish to remove that translation from site search. Check it and publish again to restore it. Drafts leave published results unchanged. The page stays public, with its sitemap and robots settings unchanged. Reindex and prune respect the published choice.

Set `collections: []` to pause indexing. This keeps the tracker schema and existing search results, disables search hooks and admin controls, and pauses index, reindex and prune. The explicit `cms search clear` command remains available. Reindex after resuming.

Each published translation has an Algolia object ID of `pages:<id>:<locale>` in the site's dedicated Content index. The shared `contentCard` holds display fields. Locale filters use `locales` and body matches use `searchText`. Locale fallback matches public delivery, but a locale must itself be published. The optional `cms-payload-search` recipe installs a Payload plugin, its generated collection migration, a dashboard panel and the Search CLI. Run `cms migrate` before writing content. Use `cms search reindex` after installation or changing Algolia applications or indices.

The plugin registers a hidden `search-entries` collection. Direct CRUD, REST endpoints and GraphQL access are disabled. Each relevant public change upserts one document per affected destination, page and locale in the original Payload transaction. The document stores delivery state and a fingerprint. Its scalar page ID survives deletion without a live relationship. The request collects unique page IDs. One Next.js `after()` callback reads committed pending rows and fetches public content. Media changes target pages whose search card uses the asset. Deletion captures the references before PostgreSQL clears them. Unpublishing or deleting a page retains its identity until Algolia confirms removal.

Admin reads use Payload’s Local API. Delivery uses the collection adapter’s atomic conditional updates, following Payload’s upload session lease pattern. A worker can claim an entry for up to five minutes. They release the database connection during remote calls, skip unchanged projections using fingerprints and acknowledge only the claimed revision. A newer edit stays pending. Oversized records are marked failed individually. Provider failures record a sanitized error for the affected batch. A terminated worker’s rows become eligible after the claim expires. External Local API callers can run `cms search index` after commit. Portable imports run indexing after successful setup.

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

Background delivery only selects pending records. After correcting a failure, use **Retry failed** in the editor or run `cms search index`. Cache expiration runs independently. The starter profile uses one curated collection on `/resources`; `/articles` separately demonstrates the automatic Latest Articles collection.

Native types and migration snapshots are generated from canonical source with all integrations selected. The shipped types describe that full schema. Regenerate types locally to restrict them to the installed collections. Shared native migrations contain the tables for optional Payload fields. Only the Search recipe installs the generated migrations and snapshots for Search Entries and the page visibility field. CMS-only compositions omit the corresponding native fields, collections and integration code. Do not create a new native migration from a reduced composition: it could propose dropping optional tables. Generate schema migrations with every optional integration and every shipped locale enabled, review them, then apply them explicitly to each database before releasing compatible code.

## PostgreSQL, storage and Vercel

Schema push, automatic database creation and automatic type/import-map regeneration are disabled. The initial migration and native generated types/import map are checked in. Apply migrations explicitly before a compatible application release; ordinary composition and startup do not migrate or seed. The runtime pool is bounded to five connections per process. Use a pooled managed PostgreSQL URL with verified TLS for serverless runtime, and a separate direct connection for migration tooling when required. Preview deployments need their own database or intentional isolated database branch and storage store/bucket. Keep database and function regions close.

Set `PAYLOAD_PUBLIC_URL` and `NEXT_PUBLIC_WEB_URL` to the same stable HTTPS origin. Provide a PostgreSQL connection, a random `PAYLOAD_SECRET` of at least 32 characters, and `REVALIDATION_SECRET`. On Vercel, choose cloud storage explicitly; configuration rejects `PAYLOAD_STORAGE=local`.

| Storage | Configuration | Notes |
| --- | --- | --- |
| Local | `PAYLOAD_STORAGE=local` | Docker development only; files live in the provider's ignored `.cache/media` directory. |
| Vercel Blob | `PAYLOAD_STORAGE=vercel-blob`, `BLOB_READ_WRITE_TOKEN` | Native adapter with direct client uploads and Payload-managed unique object paths. Public website assets; document drafts do not make asset URLs private. |
| S3 | `PAYLOAD_STORAGE=s3`, `S3_BUCKET`, `S3_REGION`, optional `S3_ENDPOINT` and `S3_FORCE_PATH_STYLE=true`, paired `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` or runtime credential chain | Native adapter with direct client uploads. Configure bucket CORS for the editor origin and signed upload methods. Set `S3_PUBLIC_URL` to use a public bucket as the image source. |

When the CLI environment sets `PAYLOAD_STORAGE`, supply the entire storage configuration there. This prevents local Web settings from overriding the target deployment.

For [Neon Object Storage](https://neon.com/docs/storage/s3-compatibility), set `S3_FORCE_PATH_STYLE=true`. Web and the CLI accept the Marketplace `AWS_ENDPOINT_URL_S3` and `AWS_REGION` defaults when `S3_ENDPOINT` and `S3_REGION` are empty. The adapter's AWS SDK reads `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` from the server environment. Keep the explicit S3 credential pair empty when using this integration.

For public media, create a public-read bucket and set `S3_PUBLIC_URL` to the absolute URL of its root, including the bucket path for path-style storage. Use the same value in Web and the CLI. Payload sets [`disablePayloadAccessControl`](https://payloadcms.com/docs/upload/storage-adapters) only for file delivery on this collection. This option does not change bucket permissions. Original files and generated variants are public immediately, including images uploaded for drafts. Keep confidential images out of this collection. Anyone with a URL can read an object, even with Vercel deployment protection enabled.

Leave `S3_PUBLIC_URL` empty to serve private-bucket objects through Payload. The starter collection still allows public reads through the application. For either mode, direct uploads require an authenticated editor. Allow `PUT` from the exact editor origin with `Content-Type` and `If-None-Match` request headers and expose `ETag` in bucket CORS.

Article lists, featured articles and article search results use one 16:10 WebP `card` variant. Payload crops around the editor’s focal point up to 2304 × 1440 (three times a 768 px card). Smaller sources keep their available resolution. Next Image handles responsive widths. A focal point edit regenerates the variant under a fresh URL so the optimizer sees a new source. Regenerate variants for existing uploads when changing the preset and reindex Search if installed. Cards fall back to the original when the variant is unavailable.

Storage adapters are registered through the top-level `storage` configuration. Blob random suffixes are disabled as required by v4. Its client upload handler is declared in `admin.dependencies`, keeping native import-map generation complete even when cloud storage is disabled locally. Versions and authorship remain explicitly disabled on service, user, media and brand-routing collections, while Pages and Site Settings retain drafts and authenticated-only version history. Images include localized alt text. Next Image uses the main CMS image URL and its intrinsic dimensions for heroes and article details. Layout-specific `sizes` guide responsive selection. The optimizer can fetch public objects directly from the configured bucket without a Payload file request. Brand-scoped local media still uses the browser request to preserve the tenant host and cookies. Verify browser upload completion, files over Vercel's request limit, replacement and deletion against the deployed editor. Private assets, orphan cleanup and a production email/password-recovery adapter are later operations work.

### Vercel demo checklist

1. Set the Web project Root Directory to `workspaces/cms-payload/apps/web`. Enable outside-root source access and Node 24. Its app-local `vercel.json` composes and installs the workspace, then builds Web through Turbo. Keep preview and initial production access protected during bootstrap.
2. Connect [Neon via Vercel Marketplace](https://vercel.com/marketplace/neon/neon). Web and imports use pooled `DATABASE_URL`. The `cms migrate` command prefers direct `DATABASE_URL_UNPOOLED`. Leave `DATABASE_URI` unset for Marketplace. An explicit `DATABASE_URI` selects a separate connection pair with optional `DATABASE_URI_UNPOOLED`. Provide one complete pair per environment. Check the target branch before migrating.
3. Set `PAYLOAD_STORAGE=s3`, the bucket, public root URL, region and credentials as described above. Use a dedicated bucket per deployment environment and grant the server read, write and delete access. Configure [Payload direct uploads](https://payloadcms.com/docs/upload/storage-adapters) with bucket CORS for the exact editor origin and the provider's signed upload methods and headers.
4. Configure the two public origins and secrets above, plus the installed Web integrations. Use private CLI configuration matching the deployment. Run `cms provision` with the private bootstrap environment for a fresh demo. Keep admin bootstrap credentials out of Web. Deploy after bootstrap. Preview branches also need the correct schema before build.
5. Confirm an unauthenticated POST to `/api/revalidate` returns 401. Check login, public and draft views, upload and replacement, article publication, related page refresh and sitemap changes before opening access. A local Docker provision does not create cloud resources.

A local production build can exercise Neon storage and database access. Verify deployment protection, browser uploads and email recovery separately on the hosted site.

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

The v4 schema history is a fresh initial baseline, not an upgrade path for the previous WIP databases. Recreate the local editorial database/volume, then run `cms provision --local` with fresh migration state. Do not apply this initial migration over a database initialized by the earlier v3 implementation. This reset is intentional for the zero-user prototype. CMS commands remain in the existing Effect CLI.

Public Local API reads continue to pass `overrideAccess: false`; trusted provisioning and Search tracking explicitly bypass access. Historical page/settings versions require a current editorial session. The v4 editor defaults publication to the active locale; use its Publish all locales action when appropriate. Publication status is locale-specific, so field fallback alone does not publish another locale. Starter pages explicitly populate and publish each supported locale, using curated translations when available and English starter content otherwise. Public caching still uses Cache Components with request/preview context outside cached functions.
