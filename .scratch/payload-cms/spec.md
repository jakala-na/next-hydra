# Payload CMS support plan

Status: Proposed

Prepared: October 2, 2026

Add Payload as a CMS Provider that supports CMS-only applications and the existing complete Commerce composition. The recommended starting point embeds Payload in the shared Next.js Web application, uses its Local API for server rendering, stores content in PostgreSQL, and demonstrates Vercel deployment with Vercel Blob. Provide S3 as an alternative storage configuration and expose Payload GraphQL for external consumers.

This is an implementation proposal grounded in canonical source and current official documentation. No compatibility spike, runtime implementation, application verification, or deployment has been performed. Choices below are recommendations unless identified as existing behavior or documented constraints.

## Existing integration boundaries

The repository already supplies most of the assembly structure this provider needs:

| Existing source | Relevance to Payload |
| --- | --- |
| `packages/create-next-hydra/CONTEXT.md`, ADR-0004, ADR-0010, ADR-0011 | One shared Web application, declarative composition, physical workspaces, explicit provisioning, ordinary customer-owned output |
| `apps/web/app/[locale]/[[...url]]/page.tsx` | Resolves the configured homepage and delegates `{ url, locale }` to `@repo/cms/components/page` |
| `apps/web/registry/templates/layout.tsx.template` | Consumes `CmsPageLayout`, `CmsLayoutIntegration`, and `getNavigation` through `@repo/cms/layout` |
| `apps/web/registry/templates/next.config.ts.template` | Already wraps shared configuration with provider-owned `withCMS` |
| `apps/web/registry/templates/proxy.ts.template` | Combines security, CMS, localization, and optional customer authentication; needs explicit handling of CMS admin paths |
| `packages/cms-contentstack/registry.json`, `packages/cms-drupal/registry.json` | CMS Provider Binding, provider-owned route files, block templates, conditional Commerce and Search recipes |
| `apps/cli/registry/templates/program.ts.template` | Always installs the selected provider's `createCmsCommand` |
| `packages/cli-core/runtime-environment*` | Local private dotenv output and publication to linked Vercel projects with exact manifests, preflight, conflict handling, and publication receipts |
| `tests/e2e/registry.json` | Workspace-local browser runner and recipe-supplied fixture composition |

GraphQL is an implementation choice inside the existing providers, rather than a requirement of the CMS Provider Alias. Contentstack resolves landing pages through its delivery API and preview hash. Drupal combines GraphQL route/entity/revision resolution with Canvas content and page templates. Their transport queries and preview protocols are different already.

CMS-only composition installs Web, the workspace CLI, and the browser runner without Commerce API/admin or customer Auth. Commerce adds the whole Commerce package and its existing applications. Crucially, `packages/commerce/registry.json` currently requires both Auth and Search Provider Slots, even though some general documentation mentions only Auth. Mixed Payload support therefore also needs a working CMS Search integration. Payload must preserve these declared requirements. The CMS editor's own authentication does not select the customer Auth Provider Slot.

## API recommendation

Use a server-only Payload content module behind the existing CMS entrypoints. Keep native Payload types, query construction, access policy, and relationship population inside `packages/cms-payload`; project into the page, navigation, link, and media shapes the renderer needs.

| Concern | Local API | GraphQL over HTTP |
| --- | --- | --- |
| Rendering in the same application | Direct Node calls without a request to the application's own deployment | Adds an HTTP boundary and deployment URL/authentication concerns |
| Types | Types generated from the selected Payload configuration | Generated schema plus the familiar urql and gql.tada workflow |
| Reuse from Drupal and Contentstack | Shared rendering and composition contracts | Client tooling is reusable; actual schema, fragments, route lookup, and preview credentials must still be authored |
| Query shaping | Explicit selection, population, relationship depth, and limits | Field selection and query complexity controls |
| External clients or separate applications | Requires server code and database access | Natural API boundary |
| Draft access | Caller must supply authenticated editor context and enforce access checks | HTTP authentication and the same collection/field policies still apply |

Payload documents Local API support for server components, hooks, and seed scripts. In Payload v3 its operations bypass access control by default. Set `overrideAccess: false` explicitly for public and preview reads, with an authenticated editor for preview. Do not rely on a version-dependent default. [Local API](https://payloadcms.com/docs/local-api/overview).

My recommendation is one rendering implementation using Local API, plus a namespaced GraphQL endpoint with a small access/parity smoke test. Avoid maintaining two complete rendering clients. If a future requirement separates CMS hosting from Web, GraphQL becomes the delivery boundary; that would be a separate deployment model rather than an unnoticed URL switch. Payload generates its GraphQL API from configuration, including complexity and production playground controls. File uploads need a separate supported upload path. [GraphQL](https://payloadcms.com/docs/graphql/overview).

Local API limitations remain material: Node runtime, database credentials and connection capacity in Web, CMS code included in server bundles, cold initialization, explicit persistent caching, and coordinated deployment of schema and consumers. Direct queries are not automatically cheap: bound relationships and pagination, index route fields, and measure representative pages. Neither transport fixes schema changes, draft authorization, or cache invalidation by itself.

## Compatibility gate

The checkout pins Next.js 16.3.1, React 19.2.8, Node 24, Turbopack, and `cacheComponents: true`. Payload 3.90.2 is the proposed stable baseline. Its versioned `@payloadcms/next` package requires Next.js `>=16.3.3 <17` on the Next 16 line, despite installation prose listing a broader range. Plan a focused Next patch update to 16.3.3, including matching Next companion packages and lockfile, rather than ignoring peer dependencies. Recheck package metadata when implementation begins and pin matching Payload package releases. [Versioned package metadata](https://github.com/payloadcms/payload/blob/v3.90.2/packages/next/package.json).

Payload's versioned installation guide explicitly says full Cache Components compatibility is not guaranteed. The first implementation slice must prove production build, admin editing/drawers, REST, GraphQL, auth, uploads, and live preview with this repository's actual wrappers and compiler. Do not globally disable Cache Components to make admin rendering pass. [Versioned installation guide](https://github.com/payloadcms/payload/blob/v3.90.2/docs/getting-started/installation.mdx).

If this gate fails, record the precise failure and evaluate a narrow provider configuration change or a separate CMS application. A separate application would make GraphQL delivery attractive and require additional runtime-environment publication support. It is not the assumed first release.

## Package and application shape

Create `packages/cms-payload` with explicit exports matching the CMS consumer imports: `components/page`, `layout`, `keys`, `next-config`, `proxy`, `security`, `cli`, and draft route modules. Supply `search` with the Search integration required for the Commerce milestone. No provider-neutral CMS extraction or existing-provider migration is needed for this feature.

Provider-owned source should contain configuration construction, collections, globals, block definitions/renderers, route resolution, content reads, preview authorization, cache policies, storage configuration, seeds, migrations, CLI programs, and tests. Thin Next route/layout entrypoints belong under `packages/cms-payload/registry/apps/web/` and are copied into Web through registry ownership.

Proposed routes:

| Route | Responsibility |
| --- | --- |
| `/admin/[[...segments]]` | Payload editor in its own `(payload)` route group and native root layout |
| `/api/cms/[...slug]` | Payload REST handlers, including its authentication and media operations |
| `/api/cms/graphql` | Payload GraphQL handler |
| `/api/draft` and `/api/disable-draft` | Existing CMS preview entrypoint convention, implemented by this provider |
| `/api/cms-maintenance/revalidate` | Protected runner for durable invalidation work if required by the commit-safe design |
| Localized catch-all | Public landing pages, articles, and CMS-managed redirects through the existing entrypoint |

Configure Payload's route paths to agree with physical Next route targets. Its root layout owns the admin document; the storefront continues to use `DocumentShell`. The current storefront root is under `[locale]`, with no shared `app/layout.tsx`, so first test a sibling `(payload)` root without moving every baseline route. Inspect emitted route types and production navigation; introduce a `(frontend)` grouping only if evidence requires it. [Payload configuration](https://payloadcms.com/docs/configuration/overview).

The proxy needs a small provider-neutral means to exclude provider-reserved editor paths from localization and customer auth redirects. Preserve security handling and existing `/api/auth`, `/api/search`, revalidation, monitoring, and ingestion ownership. Do not forward customer bearer credentials into CMS editor auth. Ensure admin CSS and storefront CSS do not bleed across roots.

ADR-0008 requires the existing Commerce administration application to remain separately deployed with its own identity realm. Embedded Payload editorial administration introduces another kind of administration. Record an explicit ADR clarification for an embedded editor with its own Users collection; do not silently treat storefront authentication as permission to edit content or move Commerce registration administration into Payload. If ADR-0008 is intended to forbid all embedded administration, the separate CMS app alternative is required.

### Composition and generated files

Register `next-hydra/cms/payload`, alias `payload`, and the binding `workspace:@repo/cms-payload@*`. Add provider identity recognition in `selection.ts` and `addition.ts`, its inventory in `scripts/sync-registry-files.ts`, and coverage for registry resolution, package closure, templates, safe refresh, and customer scaffolding. Use existing slots for Next configuration, keys, block registration, and test fixtures.

Compose Payload block configuration and renderer membership from the same selected recipes. `cms-payload-commerce` adds both the Product Collection schema and renderer only when Commerce is selected; `cms-payload-search` supplies the content projection and indexing integration when Search is selected. Keep database/storage choices as provider configuration initially; a new generic Storage Provider Slot would expand this task unnecessarily.

Generate Payload types and the admin import map from the selected materialized configuration before type checking/build. These are native generator outputs: give them explicit paths and one owner, exclude them from competing registry file ownership, and ensure refresh tolerates subsequent regeneration. Keep canonical content schemas independently type-checkable, using a baseline generated type fixture for source checks if needed; materialized types come from the selected schema at an unowned generated target. Verify that CMS-only output has no Commerce schema/imports. The spike must resolve type augmentation, source typechecking, and import-map portability together. Native generation must run without database mutation or live infrastructure access.

## Editorial model and route behavior

Start with these proposed models, using the shared Design System for output:

| Model | Baseline behavior |
| --- | --- |
| Users | CMS administrators/editors, protected management operations, no public signup |
| Media | Uploaded assets, localized alt text, dimensions, URL, optional caption |
| Pages | Localized path/title, display-title settings, layout blocks, SEO, drafts and versions |
| Articles | Localized path/title, summary, rich text, image, publication date, drafts and versions |
| Navigation global | Localized internal/external links and nested items projected into existing navigation props |
| Announcement global | Localized message/link/enabled state and the existing announcement view |
| Redirects | Validated application paths and supported temporary/permanent status codes |

Initial blocks: Hero, Rich Text, and Featured/Latest Articles. Add Product Collection through the Commerce recipe, referencing a Commerce category identifier and delegating rendering to `@repo/commerce/product/product-collection`. Payload does not own products, prices, carts, checkout, or Orders. Start with a validated identifier field; an authenticated category picker is a later enhancement.

Route resolution should return a page, article, redirect, or missing result. Normalize leading/trailing slashes consistently with homepage resolution and next-intl. Choose and enforce unique public paths across Pages, Articles, and Redirects, including locale and reserved routes; independent collection `unique` flags cannot establish cross-collection uniqueness. The schema spike should decide whether a small transactional route index is warranted. Reject duplicates and redirect loops; test slug changes, parent paths, missing locales, and valid paths containing nested segments.

Use the application's existing locale set, including `en-US`, with an explicit Payload locale mapping and fallback policy. Begin with localized fields and one shared layout structure; locale-specific block structure would be a separately specified capability. Missing translated routes return 404 rather than silently borrowing another locale's URL. Editorial fallback for text fields can be enabled deliberately. Per-locale publication is not assumed; the model and tests must document its actual release behavior. [Localization](https://payloadcms.com/docs/configuration/localization).

Add page/article metadata using published or authorized preview reads. The current baseline sitemap lists only `/`; complete CMS URL enumeration is a separate shared-contract enhancement. Do not present that baseline as a content sitemap. Ensure editor and preview responses are excluded from indexing.

## Preview and live preview

Preview is authenticated access to a saved draft. Live preview keeps an editor's embedded page updated while they work. Implement both explicitly:

1. Configure native collection preview/live-preview URLs using the correct workspace/deployment origin, locale, collection, and document ID. Preview by ID so an unpublished entry or changed slug is addressable.
2. At `/api/draft`, authenticate the Payload editor from request headers and authorize reading the requested document before enabling Draft Mode. Validate destination paths and origins; never trust an arbitrary redirect query parameter.
3. Resolve an authenticated preview context outside cached functions. Pass the editor into Local API with access checks enabled. Draft Mode by itself grants no CMS permissions; expired sessions fail closed.
4. Load draft pages, navigation, announcements, and relevant relationships without persistent public caches. Public collection/field access must remain publication-aware even when callers submit `draft=true`.
5. Use Payload's `RefreshRouteOnSave` component with autosave to refresh the actual Server Component tree. Test changed text, block additions/reordering, relationships, navigation, and Commerce blocks. Include a visible preview state and exit action.
6. Exit clears preview state and returns to published behavior. Validate behavior after editor logout and session expiry, including iframe refresh.

Saved draft/version behavior comes from Payload's native draft configuration. [Drafts](https://payloadcms.com/docs/versions/drafts). The server preview integration refreshes after save/autosave, rather than rendering each unsaved keystroke. Proposed starting autosave interval: approximately one second, adjusted after measuring latency and database load. [Server preview](https://payloadcms.com/docs/live-preview/server).

Client-side `useLivePreview` can display unsaved form state faster, but requires a client-capable renderer and relationship handling. Keep that as a focused enhancement for suitable presentation blocks; do not duplicate the entire Commerce-capable page renderer to promise immediate keystroke updates. [Client preview](https://payloadcms.com/docs/live-preview/client).

Preview rendering must tolerate incomplete drafts with missing required fields, unresolved relationships, and deleted media, using safe placeholders where appropriate. Public rendering should still enforce its published-content contract.

Use same-origin admin/preview for the first deployment. Validate exact allowed origins for iframe messages, framing, CSRF, and CORS. Avoid copying Contentstack's preview-hash protocol or Drupal's cross-origin cookie rules. Configure remote preview origins only when needed and test Vercel Deployment Protection separately from CMS login.

## Published caching and invalidation

Public reads use explicit Next Cache Components functions with locale/path arguments, bounded cache lifetimes, and product-neutral tags for routes, document IDs, menus, announcements, and referenced content. Keep request headers, editor sessions, and SDK instances outside cached arguments. Cache only published projections; choose short-lived or uncached misses so new content appears promptly.

Publishing, unpublishing, deletion, redirects, path changes, navigation changes, and media/reference changes must invalidate all affected projections. For the first release, broad per-collection tags are preferable to an incomplete dependency graph. Evict both old and new route keys when a path changes. Pure draft autosaves do not invalidate published content.

Do not claim that `afterChange` or `afterOperation` is a database post-commit hook. In the proposed version, the collection update implementation can run its final hook before committing. An early cache eviction can refill with old data. [Versioned update implementation](https://github.com/payloadcms/payload/blob/v3.90.2/packages/payload/src/collections/operations/update.ts).

Proposed robust design: persist invalidation intent in the same database transaction, threading the original Payload `req` through nested writes. Drain committed intents from the Next adapter after top-level mutations complete, and supply a protected retry runner for failures. Prove coverage of admin REST mutations, GraphQL, local provisioning, and any server actions; choose the smallest mechanism that provides that coverage. Never insert a network callback inside an open transaction or use an in-memory fire-and-forget queue. Test rollback, concurrent reads during publish, retries, and stale caches after unpublish. Do not cache invalidation/migration jobs through Turbo.

## PostgreSQL and storage

Use `@payloadcms/db-postgres` with a managed PostgreSQL database, small configurable pool limits, TLS verification, indexed public route lookups, and explicit migrations. Recommend Neon through Vercel Marketplace for the demonstration; another PostgreSQL service remains supported through connection configuration. Vercel now connects external PostgreSQL providers through Marketplace rather than offering the retired Vercel Postgres product. [Vercel PostgreSQL](https://vercel.com/docs/postgres).

Reuse the Payload initialization mechanism within a warm process, while accounting for many concurrent serverless instances. Test pooled runtime connections and provider-specific direct connections for migration tooling; do not assume every pooler supports every migration operation. Disable development schema push against shared or production databases. [PostgreSQL adapter](https://payloadcms.com/docs/database/postgres).

Create an initial checked-in migration after the content model stabilizes. Apply migrations through an explicit serialized release step before building against the updated schema; production startup and ordinary composition must not create or seed databases. Use expand/contract changes where old deployments may still run. Database rollback is separate from Vercel code rollback. [Migrations](https://payloadcms.com/docs/database/migrations).

For file storage, implement two mutually exclusive configurations:

| Storage | Intended use | Required behavior |
| --- | --- | --- |
| Vercel Blob | Default Vercel demonstration using public website assets | Native Payload adapter, authenticated direct client uploads, environment-specific store/prefix, no persistent filesystem storage |
| S3 | Alternative deployment and applications requiring stronger asset access policy | Native adapter, bucket/region/endpoint configuration, scoped credentials, explicit CORS, tested serving and upload authorization |

The pinned Blob adapter supports public asset access. Do not imply draft document permissions make Blob URLs confidential. Private prepublication media requires another verified serving arrangement; choose S3 with a private bucket and access-controlled serving if that becomes a requirement. Deployed configuration must fail when required cloud-storage credentials are missing instead of falling back to function-local storage. [Versioned Blob adapter types](https://github.com/payloadcms/payload/blob/v3.90.2/packages/storage-vercel-blob/src/adapter.ts).

Use the supported direct upload paths to avoid Vercel's 4.5 MB request-body limit. Validate file type/size, upload-token authorization, media-record finalization, replacement and deletion, and files larger than that limit in the deployed app. [Storage adapters](https://payloadcms.com/docs/upload/storage-adapters), [Vercel limits](https://vercel.com/docs/functions/limitations).

The upload spike must also prove how direct-uploaded images obtain dimensions, focal points, and transformations. Prefer serving originals through storage and using Next image optimization for the first release, with local image-size generation disabled where unnecessary. Do not assume bypassing upload limits also provides unlimited server-side image processing. Configure precise image host/path patterns, immutable replacement URLs, and explicit orphan cleanup policy.

## Provisioning and Vercel deployment

Expose provider-owned `cms provision`, native migration commands/status, and a diagnostics command through the existing workspace CLI. Follow ADR-0003 with Effect programs, typed failures, replaceable capabilities where needed, and thin command adapters. Before writing Effect implementation, run `effect-solutions list`, inspect the relevant configuration/service/error/testing/CLI guides, and consult the local Effect v4 source.

The proposed provisioning flow is:

1. Preflight the selected database/storage configuration and the local/Vercel environment destination, with secrets redacted.
2. Generate or acquire runtime secrets and validate database/storage connectivity without destructive changes.
3. Apply the baseline migration through the selected target connection.
4. Create the first administrator from operator-supplied credentials before exposing a public deployment. Seed optional product-neutral sample content/media with stable identities; a rerun must not overwrite editorial changes.
5. Publish the exact runtime manifest and return a receipt listing completed setup and remaining manual steps. Report partial failure honestly so retries do not duplicate resources.

Use the existing private dotenv and Vercel publication implementation. The database URL, Payload secret, storage credentials, and maintenance secret belong to Web only. Keep bootstrap passwords and migration-only credentials out of application runtime manifests. CLI schema/seed execution should load provider configuration independently of Next request APIs. The repository's publisher intentionally does not publish to Vercel Development; use local output for development.

First-release infrastructure creation can be an explicit operator step through Neon/Vercel Blob or S3, followed by automated application bootstrap. The current environment publisher is not an infrastructure provisioning API. Fully automated database/bucket creation would be a later, separately scoped provider capability.

Add named definitions `cms-payload` and `storefront-payload`, each with settings-only ignore rules, documentation, and app-local Vercel configuration. The former selects Payload plus optional navigation search; the latter selects Payload, WorkOS, commercetools, and Algolia, matching the current supported storefront stack. CMS-only deploys one Web project hosting storefront plus Payload. Commerce retains its existing Web/API/admin deployments; Payload stays in Web.

The deployment guide must cover Root Directory, outside-root source access, the existing compose/install workflow, deterministic generation, the explicit migration release step, Node runtime, database/function region alignment, environment isolation, stable domains, editor email/password reset, uploads, and rollback. Payload expects managed external persistence on serverless hosts. [Deployment](https://payloadcms.com/docs/production/deployment). Configure a production email adapter and test password recovery; local logging is insufficient for an operable editor account. [Email](https://payloadcms.com/docs/email/overview).

Production and Preview deployments use separate databases or intentional isolated branches, distinct storage configuration, and their own secrets. A new Preview environment must have compatible migrations and seed data; changing an environment URL alone does not produce an isolated CMS. Revisit task-cache policy for builds that read editorial content: source hashes do not detect database changes. Keep jobs such as scheduled publishing outside baseline scope unless a protected Vercel runner is deliberately configured.

## Implementation sequence and acceptance

| Slice | Work | Exit evidence |
| --- | --- | --- |
| 1 Compatibility and topology | Next patch alignment; Payload pins; minimal PostgreSQL config; admin/API roots; proxy exclusion; native generation; Cache Components/Turbopack proof; ADR clarification | Production build plus editor login/save, API read, image upload, and preview refresh work in a freshly checked composed workspace |
| 2 Composition support | Provider registry/binding/alias; owned routes; templates/blocks; manifests; named CMS-only definition; customer creation coverage | Payload selected through CLI/definition, safe refresh/conflict checks pass, output is standalone and product-neutral, no Commerce/auth dependencies in CMS-only output |
| 3 Content delivery | Pages/articles/navigation/announcement/media; route resolver; localization; links/rich text; metadata; published access | Deterministic seed renders homepage, nested page, article, navigation and announcement; invalid routes/duplicates/locales behave as specified; anonymous REST/GraphQL/Local reads cannot reveal drafts |
| 4 Editorial workflow | Saved preview, Draft Mode authorization/exit, autosave/live refresh, global/reference draft reads, cache policies and commit-safe invalidation | Editor sees draft/autosave updates; public visitors retain published content; publish/unpublish/delete/path change and rollback checks prove cache behavior |
| 5 Operations and uploads | Provision/migration/diagnostics commands; local/Vercel manifests; Blob and S3 paths; email; isolation and retries | Empty DB bootstrap and safe rerun pass; secrets stay private; deployed direct uploads exceed 4.5 MB successfully; password reset and storage lifecycle work |
| 6 Search and Commerce composition | Published content Search projection/backfill/update/delete; conditional block/schema/seed recipe; `storefront-payload`; existing Commerce runtime integration | CMS-only contains no Product Collection schema; mixed composition satisfies required Auth/Search slots, renders the core collection, searches published content/products, and passes relevant existing Commerce journeys |
| 7 Deployment demonstration | Vercel settings/runbook; migration release flow; deployment smoke checks; supported CI row and documentation | A real Vercel deployment demonstrates editor login, create/edit/preview/publish, images, localized public pages and invalidation; exact workspace/revision/results recorded |

Algolia content integration is required before claiming support for the current Commerce composition. Implement it as a conditional `cms-payload-search` recipe, reusing `ContentSearchProjection`, `ContentSearchHit`, and the existing Search indexing capabilities. Provide a published localized projection, initial backfill, and publish/unpublish/delete updates through durable retry work; drafts must never enter the public index. Keep write credentials scoped to the indexing path, with the existing Search provisioning manifest and handoff rules. Navigation search can use the baseline navigation projection immediately in CMS-only output. During intermediate CMS-only work, reject unsupported Search selection explicitly rather than allow a missing export; remove that constraint only when the recipe is operational.

Keep a representative CMS-only CI composition and one supported Commerce composition. Do not generate a Cartesian product of auth, database, and storage variants. Source provider tests cover access, paths, locales, projections, migrations, and provisioning; meaningful PostgreSQL integration tests cover draft/version/access and transaction behavior. Browser scenarios belong with the owning CMS package and use the composed runner and real provider fixtures, with isolated records and cleanup.

Before every local application or browser check, refresh canonical changes and require `compose <name> --check` to pass. Confirm the runner/server belong to that workspace and dependencies are installed. Run registry/composition checks, provider typecheck/tests, `pnpm test:environment`, relevant boundary checks, and a fresh customer scaffold. Every Vitest script must set `NODE_ENV=test`. Recheck all existing compositions when changing shared proxy/templates or the Next catalog.

For deployed verification, distinguish manual smoke checks from automated E2E results and ensure test code matches the deployment revision. Rendering an admin screen alone is not acceptance of the CMS integration. Scheduling, advanced publication workflows, multi-tenancy, content migration from existing CMSs, editor SSO, confidential Blob assets, and a separately hosted Payload service remain later scope.

## Decisions to retain in the implementation handoff

The recommended baseline is embedded Payload, Local API rendering, PostgreSQL, and public Vercel Blob assets, with S3 available. The earliest uncertainties are Cache Components compatibility, independent admin/root routing, selected-config type generation, cross-collection localized path uniqueness, commit-safe invalidation, and direct-upload image behavior. Resolve them in small working slices before extending schemas or announcing support.

The first milestone should be a CMS-only Vercel application demonstrating the complete editorial loop. The mixed Commerce milestone then proves that Payload composes with the existing Commerce package without moving Commerce responsibilities into the CMS.
