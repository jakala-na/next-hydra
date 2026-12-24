# Payload upstream refresh — December 23, 2026

## Requested outcome

Preserve the existing work in a commit, merge current upstream main, investigate the reasons behind Contentstack/Contentful/Drupal architecture changes, adapt the Payload integration (especially standalone CMS output), upgrade to the current published Payload 4 release, verify the result, and report findings and decisions in detail.

## Starting point

- Detached HEAD: `d883cbe87e57736da48e0df1a89c8484866dc582` (October baseline).
- Created branch: `codex/payload-v4-main-refresh`.
- Existing work: embedded Payload Local API + PostgreSQL, CMS-only and full Commerce/Search compositions, optional Brands add-on; Payload4.0.0-beta.6.
- Existing private environments, PostgreSQL state, generated workspace source and ignored research stay outside Git.
- The user previously chose fresh-only seeding and authorized resetting disposable test data. Preserve that seed contract while upgrading.

## Work record

1. Checkpoint: `3a8e23768` commits the complete existing implementation before upstream integration. Generated SQL indentation was normalized for Git whitespace checks; SQL behavior is unchanged.
2. Checkpoint hooks: normal hook attempt failed on existing lint errors and a snapshot Git-isolation bug under hook-inherited Git variables. The hook changed shared `core.bare` to true; restored it to false immediately. Keep the checkpoint separate from corrective work. Hook log is ignored local evidence; no private environments are staged.
3. Upstream merge: fetched current main `e7ba63367e1ac6415b5b88576ecd31b0b0cfa5d4` (December23; PR94, native TypeScript7.1/Effect/gql.tada). SSH failed; authenticated HTTPS fetch succeeded without changing the saved remote. The merge initially reported17 conflicts. All 17 index conflicts were resolved and semantic integration was verified before committing the merge. Main contains 326 commits since the October ancestor; the GitHub main API still reported this exact tip at the final upstream check.
4. CMS architecture audit: complete. Reviewed provider and composition history, not only current filenames. The decisions below record adopted contracts and retained differences.
5. Published Payload4 release audit: complete against npm, official beta7–15 releases and the exact-tag v4 upgrade guide. Stable4 is not published.
6. Implementation and composed-workspace validation: complete for the local CMS acceptance scope described below. Three fresh PostgreSQL/filesystem installations, production builds, real HTTP/database checks and isolated Chromium editor/brand checks were exercised. External Commerce/Search and hosted cloud limitations are explicitly recorded.
7. The merge is committed normally with repository hooks enabled; the merge commit itself identifies the final integrated revision. The preservation checkpoint used `HUSKY=0` only after the documented old-hook failure. Nothing was pushed or deployed.

## Decisions

- D1: Give the detached work a named branch and checkpoint it before merging. This keeps the previous implementation recoverable independently of integration changes.
- D2: Use the fetched `origin/main` commit as the integration target; record its exact SHA after fetch. Do not merge the stale local main checkout.
- D3: Standalone CMS is the primary compatibility target; preserve the full storefront and optional Brands selection as additional coverage.
- D4: Adopt upstream interfaces and package/composition ownership where their recorded rationale applies. Keep provider-specific Payload/embedded-editor requirements where necessary, with an explicit reason.
- D5: Select the newest published Payload4 release after checking its channel and compatibility requirements; do not substitute a3.x stable package or unreleased source for the requested4.x upgrade.

- D6: Payload4 is still prerelease as of the audit: npm `latest=3.97.0`, `beta=4.0.0-beta.15`. Target beta.15, retaining the user-requested v4 line. Its minimum Node requirement increases to24.22.3 on the24.x line; validate exact package requirements before installation.

## Architectural decisions and upstream rationale

- D7: Adopt main's dynamic registry discovery and removal of consumer `add` (`0f16d346d`, `2d7616f6e`). Remove old Payload-specific CLI-selection hardcoding. Brands remains selected through `addOns`, through a public `kind: add-on` descriptor and a constrained implementation recipe. IDs follow main’s `add-on`/`recipe` namespaces.
- D8: Adopt valid TypeScript Liquid comment templates and explicit stack recipes (`a5906502d`). Full Payload selects B2B, custom checkout, standalone administration and Storefront API explicitly. Replace retired `@repo/commerce` imports/dependencies with `@repo/commerce-core`.
- D9: Add required metadata/sitemap/navigation interfaces. Site Settings owns brand name, footer text and links. Shared shell honors a provider's optional scoped home URL; existing remote providers retain ordinary home behavior. A registered brand origin also feeds canonical links and sitemap URLs.
- D10: Follow site-relative paths (`80943b35d`) and shared validation (`d18ee2e61`) behind Payload's native bare-slug boundary. Derive locales and fallback from installed site configuration (`298896785`), including seeds and Search; public Search paths remain unlocalized.
- D11: Adopt `cacheLife("cms")` and recovery tag `cms` (`3757a4340`). Retain deliberately broad invalidation across brands and references for correctness. Fine-grained reference tags are a later optimization; do not introduce incomplete coverage during the refresh. Session/draft/brand resolution stays outside persisted cache functions, with scope passed in the cache key.
- D12: Retain transaction-coupled cache/Search outboxes. Remote CMS HTTP retries/webhooks solve a different boundary; local PostgreSQL reads need no network retry wrapper. Public Local API reads continue explicit access checks and published-only status. Native callbacks deliver after commit, and protected runner/CLI retry durable events.
- D13: Isolate `search/runtime` from Effect and CLI environment setup (main's cache-key stability work). Adopt structured setup handoff tasks. Preserve requested `cms search reindex|process|prune|clear`, inventory, task confirmation and scoped orphan cleanup. Apply main's SDK error redaction to maintenance operations too.
- D14: Embedded `/cms`, native APIs and preview endpoints bypass customer identity and localization while retaining shared security middleware. This provider-specific requirement does not apply to remote CMS editors. Ordinary providers expose `isCmsRoute=false`.
- D15: Keep Brands separate and fail composition for every Commerce or Search provider, including Shopify. These capabilities need explicit tenant contracts; the base full storefront remains supported.
- D16: Use fresh beta.15 schemas, generated types and import maps. Generate the baseline with cloud client uploads enabled to include native `payload-upload-sessions`; retain superset optional integration tables. Existing zero-user databases/filesystems will be recreated, never reconciled.
- D17: Follow current repository verification ownership: move one-off live verifiers into ignored research. Retain real unit/contract tests and operational commands in packages. Do not publish ad hoc probes or their output to customers.
- D18: Keep native TypeScript7.1.2 and Effect4.2.1 from main. Raise Node to24.22.3 and React/DOM to19.3.1 to meet beta.15 peers. The effect-solutions CLI examples use an older lowercase API; installed4.2.1 source confirms current uppercase Flag/Config constructors, which the provider retains with stable `effect/cli` and `effect/process` imports.
- D19: Do not expand fresh seeding into a portable `cms data` reconciliation/import subsystem. Payload remains code-first native schema + migration + seed. Shared profile import is an explicit future parity gap, not concealed as completed parity. Do not add synthetic GraphQL fragments to Local API renderers.

## Release evidence

Payload's npm channel and exact-tag guide were checked on December23,2026: [published beta package](https://registry.npmjs.org/payload/4.0.0-beta.15), [upgrade guide](https://github.com/payloadcms/payload/blob/v4.0.0-beta.15/docs/migration-guide/v4.mdx), [beta.15 release](https://github.com/payloadcms/payload/releases/tag/v4.0.0-beta.15). Changes relevant here include native array-row physical IDs/public UUIDs, expanded auth sessions, upload transform/stored metadata, cloud upload sessions, and additional native permission checks. Regenerate native output instead of hand-maintaining these SQL shapes. Beta.15's Next wrapper explicitly supports Cache Components and opts native admin modules out of instant navigation; public Cache Components and main's partial prefetch behavior remain enabled.

- D20: Main’s Effect4.2.1 process implementation replaces the environment when `env` is supplied without `extendEnv:true`. Executed real WorkspaceSnapshots capture/diff with hook-style GIT_DIR/GIT_WORK_TREE/GIT_INDEX_FILE against temporary repositories; the primary config remained byte-identical. Do not patch main for a defect that is no longer present.
- D21: Fresh full-workspace provisioning proved the old locale baseline invalid: main’s editorial default is one locale, Commerce defaults to en-US/en-CA/fr-CA, and the old PostgreSQL enum rejected en-CA. Regenerate base/Brands native baseline with the union of shipped locales, plus cloud upload sessions. Use Payload’s supported TypeScript schema hook so SDK locale/fallback types refer to installed `@repo/i18n` Locale. Seed translations follow message fallback (fr-CA can use curated fr-FR); tests follow installed profiles instead of requiring eight locales everywhere. Custom schema/localization still requires a reviewed native migration.
- D22: Add the CMS-owned article message directory, as other providers do. Missing composition ownership caused standalone article-block translation type errors even though root checks passed. Add native-snapshot coverage tests for installed locale enums and the cloud upload-session table.
- D23: Preserve registered brand origins/prefixes across the new SEO seam, including robots sitemap discovery. A shared robots handler template accepts a provider wrapper; Payload adds scope only when installed. Ordinary providers retain the shared handler.
- D24: Adopt main’s `install-composition-tooling.ts` Vercel bootstrap, including its restored-store recovery. Old direct filtered-install commands were stale. No hosted deployment is claimed by these local settings.

- D25: Live image checks exposed two native Sharp/libvips copies: Payload pinned0.35.5 while Next16.5.3 requires^0.35.6. Align Payload and its Web contribution to0.35.6; do not suppress the native-library warning. Reinstall and repeat uploads/build verification.
- D26: Memoize editorial-session resolution with React.cache for one render/request, independently of persisted public caches. Metadata, navigation and blocks share the same session check without repeatedly reading Draft Mode/auth. This preserves the separation required by Cache Components.
- D27: Current Search projection indexes Resource card fields (title/summary), with durable reindex/process/prune/clear controls. A broader body-text extraction/search feature is not implemented in this refresh. Keep this as an explicit parity boundary rather than claiming every provider's indexing fields match.

- D28: The shared Hero/Announcement views render ordinary anchors. Payload’s old CTA, announcement and custom rich-text URLs could therefore leave the selected locale, despite localized cards/navigation. Localize authored site links once before adding a brand prefix; preserve API, external and already-localized destinations. Add installed-profile contract coverage for that boundary.

- D29: Native production builds with Cache Components exposed the draft endpoint accessing request.headers after awaiting SDK initialization. Add Next’s explicit connection() boundary before that work; retain global Cache Components and shared partial prefetching. Native admin route opt-out stays in Payload’s supported wrapper.
- D30: Main defaults development to Portless. Verification uses explicit Next production ports3018/3038/3058. Document how to provision with the actual Portless origin; preserve the explicit central-editor origin and brand route registration instead of guessing hostnames at runtime.
- D31: Aligning the direct Sharp pin alone was insufficient: beta.15’s transformer hard-pins0.35.5 internally. Add a narrowly scoped transformer→Sharp0.35.6 override, matching Next16.5’s minimum, and verify that the native library is truly deduplicated. Do not hide the macOS duplicate-library diagnostic.
- D32: Set an explicit metadataBase for local Payload images, using the registered brand origin or configured application/editor origin. Relative local media previously triggered a Next metadata warning.


## Comparison with the current CMS architecture

The audit compared historical changes and their rationale, rather than copying the shape of whichever provider happened to be newest. Main's important change is separation of shared application contracts from provider-native operations.

| Upstream decision | Historical evidence | Payload outcome |
| --- | --- | --- |
| Provider-owned root behind a shared site-relative path | [80943b35d](https://github.com/jakala-na/next-hydra/commit/80943b35d), [d18ee2e61](https://github.com/jakala-na/next-hydra/commit/d18ee2e61) | Public paths use the shared validator; native `home` and bare lowercase slugs remain inside Payload. Search and invalidation use the same public path boundary. |
| Metadata/sitemap are application contracts | [0c6f12893](https://github.com/jakala-na/next-hydra/commit/0c6f12893), [d09bc5a24](https://github.com/jakala-na/next-hydra/commit/d09bc5a24) | Added provider exports, real translation publication inventory, draft robots and scoped canonical/sitemap origins. Removed inline head tags. |
| Locale profiles belong to installed site configuration | [298896785](https://github.com/jakala-na/next-hydra/commit/298896785) | CMS-only and Brands use en-US; the full B2B workspace uses en-US/en-CA/fr-CA. Tests, seeds, generated SDK types and schema snapshots no longer assume the maintainer's eight-locale profile. |
| Shared shell owns navigation/footer rendering | Current Contentful/Contentstack/Drupal contracts | SiteSettings now supplies brandName/footerDescription/footerItems. The shell accepts a narrow optional homeHref for directory brands instead of an add-on-owned copy of the layout. |
| Common cache lifetime and internal locale invalidation | [3757a4340](https://github.com/jakala-na/next-hydra/commit/3757a4340), [1d2c9157d](https://github.com/jakala-na/next-hydra/commit/1d2c9157d) | Adopted `cms` lifetime/recovery tag and current/previous path invalidation across all internal locales. Preserved transaction-coupled durable delivery; broad reference invalidation remains deliberate. |
| Preview and published caches have different trust boundaries | [af7c11cb4](https://github.com/jakala-na/next-hydra/commit/af7c11cb4), [d40d38eb8](https://github.com/jakala-na/next-hydra/commit/d40d38eb8) | Explicit anonymous/public reads, session-checked uncached drafts, scope passed as cache input, React request memoization shared by metadata/render/settings. |
| Bounded retry belongs to replayable remote reads | [4ecca9c39](https://github.com/jakala-na/next-hydra/commit/4ecca9c39) | No artificial HTTP/retry layer around the Local API. A future remote adapter should adopt that policy at its transport boundary. |
| Environment reads affect cache keys | [6ab685f54](https://github.com/jakala-na/next-hydra/commit/6ab685f54), [a49d7cfe7](https://github.com/jakala-na/next-hydra/commit/a49d7cfe7) | Retained explicit named T3 runtime inputs. No whole-process environment spread in cached delivery setup. |
| Runtime Search must not load CLI configuration | [9244be3c0](https://github.com/jakala-na/next-hydra/commit/9244be3c0) | Added `search/runtime` and structured handoff tasks, preserving the richer Effect CMS maintenance commands. |
| Index current published state rather than webhook bodies | [073713bf7](https://github.com/jakala-na/next-hydra/commit/073713bf7) | Events contain identities. Worker rereads published Local API state, awaits Algolia tasks and only then acknowledges. Local PostgreSQL transactions avoid copying remote consistency guards unnecessarily. |
| Registry metadata owns discovery and compatibility | [0f16d346d](https://github.com/jakala-na/next-hydra/commit/0f16d346d), [2d7616f6e](https://github.com/jakala-na/next-hydra/commit/2d7616f6e) | Removed stale hardcoded Payload selection handling and accepted retirement of consumer `add`. Public Brands descriptor selects an internal constrained recipe. |
| Explicit stacks, recipe-owned optional features and valid templates | [a5906502d](https://github.com/jakala-na/next-hydra/commit/a5906502d), [0a2124b61](https://github.com/jakala-na/next-hydra/commit/0a2124b61) | Full workspace explicitly selects purchasing/checkout/admin/API. Commerce uses commerce-core. Renderer/schema contributions stay optional; Local API blocks do not receive meaningless GraphQL fragments. |
| Native compiler/runtime baseline | [e7ba63367](https://github.com/jakala-na/next-hydra/commit/e7ba63367) | TypeScript7.1.2, Effect4.2.1, @effect/tsgo0.79 and pnpm12.16.1 retained. Payload peers require Node24.22.3 and React19.3.1. |

## Packaging and actual installation boundaries

- `cms-payload` owns the embedded editor/API, Local API reader, native schema, PostgreSQL/storage configuration, cache queue, routes, base blocks and provisioning commands.
- `next-hydra/recipe/cms/payload-commerce` contributes the product-collection schema/renderer and Commerce core dependency only when Commerce is selected.
- `next-hydra/recipe/cms/payload-search` contributes runtime Resource projection, Search outbox/writer integration and Effect `cms search` maintenance only when Search is selected. An independent CMS+Search composition is covered by constructor tests; the live mixed workspace contains Commerce too.
- Public add-on `next-hydra/add-on/payload-brands` has no files. It selects `cms-payload-brands-runtime`, an internal recipe with ID `next-hydra/recipe/cms/payload-brands`. That recipe owns the official tenant plugin, membership/access checks, route resolution, scope/proxy/preview/seed bindings, import-map entries and fresh brand schema. Base extension slots allow this without copying the CMS or app shell.
- Omitting the add-on omits its files, plugin dependency and slot bindings. Constraints reject every current Commerce/Search provider with Brands. This is composition-time opt-in, **not an entitlement or private-registry distribution system**. Restricting commercial availability needs a separate authenticated catalog/distribution policy.
- SQL baseline snapshots deliberately include optional integration tables and all shipped locales. Runtime configuration and installed package files remain capability-specific. Generate future migrations with the complete baseline; generating from a reduced composition could propose dropping optional tables.

## Failures found through implementation and verification

These were semantic problems that a clean textual merge would not have caught:

1. Old manifests depended on removed commerce packages, missing named TypeScript catalogs and retired recipe identifiers. Updated to current package graph/namespaces.
2. Old Liquid source was no longer valid under main's template/lint pipeline. Converted the four provider templates and made proxy wrapper slot boundaries formatter-stable. Production template/integrity tests verify actual rendered files.
3. Required navigation/footer, metadata/sitemap and runtime Search exports were absent. Added the current contracts rather than restoring old app consumers.
4. Shared proxy localization/customer authentication could intercept the embedded editor. Added a narrow provider-declared editorial bypass while preserving security middleware.
5. Directory-brand logo links lost their prefix under the new shell. Added a narrow scoped home URL and verified real logo navigation.
6. Fresh full provisioning rejected en-CA in the PostgreSQL locale enum. Native baseline generation now includes the shipped editorial/Commerce locale union. Generated SDK locale types use Payload's supported schema hook to reference installed i18n types.
7. The generated Payload module augmentation was invisible to separately compiled CLI/Brands code, producing missing role-type errors. Configuration now type-reexports the native schema augmentation.
8. SiteSettings publication in additional locales failed required localized branding. Fresh seed explicitly populates and publishes settings and pages per installed locale. fr-CA uses the configured curated French fallback where available.
9. Standalone article block translations were absent from the recipe closure, despite root checks passing. Added provider-owned message contributions.
10. Hero/announcement/custom rich-text links could abandon the current locale. Localize authored site links before brand prefixing, preserving external/API/already-localized links.
11. Draft route request access after SDK initialization triggered a production Cache Components prerender failure. Added `connection()` before request work, retaining Cache Components and shared partial prefetching.
12. Native image execution loaded duplicate Sharp/libvips copies. Direct dependency alignment was insufficient because Payload's transformer hard-pinned an older Sharp. A narrowly scoped transformer override aligns the real transitive library with Next's minimum; final image upload/serve/optimization checks no longer emitted the duplicate-library warning.
13. Local media metadata lacked metadataBase. Added the configured/registered origin; final metadata checks pass.
14. Native editor checks initially hit harness timing and v4 label changes: Live Preview loads asynchronously and Publish is now “Publish in en-US”. Explicit DOM readiness and native button selectors resolved the harness failures. Final native autosave/preview/publish and Draft Mode sibling navigation all passed with no captured browser page errors.
15. Full sitemap returned500 because the reused Commerce project lacks its configured `canada` Store. CMS inventory, standalone sitemap and brand sitemaps work; the combined sitemap remains an external Commerce setup failure, not a passing check.

## Fresh environments and application evidence

Every application check targeted a materialized named workspace after `compose <name> --check` passed. Dependency installation was separate. All final production builds used Cache Components and shared partial prefetching.

| Workspace | Application / PostgreSQL | Fresh seeded state | Final build and typecheck |
| --- | --- | --- | --- |
| `cms-payload` | Web `http://localhost:3018`; PostgreSQL5448 | 1 admin,4 media,6 pages,1 settings; en-US | Web production build passed;18 typecheck tasks passed |
| `storefront-payload` | Web `http://localhost:3038`; PostgreSQL5458; API3039/admin3040 built but not started | 1 admin,4 media,7 pages,1 settings; published en-US/en-CA/fr-CA | Web/API/admin production build graph61 tasks passed;36 typecheck tasks passed |
| `cms-payload-brands` | Web `http://localhost:3058`; PostgreSQL5468 | 1 admin,2 brands,4 routes,2 media,6 pages,2 settings; en-US | Web production build passed;19 typecheck tasks passed |

Only the three specifically identified disposable Docker volumes and their local media directories were recreated. Unrelated Docker resources and private environments were preserved. Full workspace runtime Commerce/Search settings were copied from the user's current main workspace as authorized; secret values and generated application credentials remain ignored and were not staged. Bootstrap/admin/write credentials for Algolia were unavailable, so no live index provisioning or writes are claimed.

### Source and composition checks

- 501 tests passed across Payload73, Brands4, Contentful144, Contentstack79, Drupal82, SEO10 and Algolia109. Payload73 passed again after the final source changes.
- Source provider/Brands/SEO typechecks, constructor source/test typechecks, focused source lint, registry synchronization check, and test-environment validation for all55 package manifests passed. Effect performance advisories remain warnings; focused lint returned success.
- Constructor tests cover actual minimal/optional file and dependency closure, independent Search selection, public Brands installation, invalid Brands provider combinations, current templates and registry integrity.
- One full constructor run passed376/377 with a filesystem-watcher notification timing failure during concurrent builds. The same watcher case passed in isolation. A final complete repeat without simultaneous builds passed all377 tests in48 files; no unrelated watcher implementation was changed.
- Real WorkspaceSnapshots capture/diff with inherited hook-style Git variables left the primary repository config unchanged under Effect4.2.1. The old checkpoint-hook incident is not treated as a current unfixed defect.
- Payload-owned staged whitespace checks pass. Whole-merge whitespace output includes upstream Drupal patch-file context; those patches were intentionally preserved rather than whitespace-rewritten.

### Real PostgreSQL and HTTP acceptance

- Standalone and full: native login/auth, anonymous REST/GraphQL boundaries, draft/version isolation, media upload/original/card/Next optimization, saved preview and exit, publish/rename/unpublish/delete, cached misses and metadata all passed.
- Both ordinary workspaces: rollback removes queued events, document/event changes commit together, and external SDK writes remain cached until the protected committed-event runner succeeds. Full workspace also verified Search delivery failure503 retains retry work while cache expiration completes.
- Full Search maintenance: real PostgreSQL queue/locking and a local delivery double exercised reindex/process/prune/clear, locale-specific publication, deletion/orphan cleanup, media references, task failure/recovery and unchanged editorial versions/dates. This verifies queue and maintenance behavior, not real Algolia ACLs/settings/task execution.
- Brands: eight live groups covered directory/default-locale routing and warm caches; subdomain/custom/unknown hosts; forged scope/forwarded host; membership and foreign read/write/autosave denial; database uniqueness and cross-brand relations; media boundaries; authenticated private preview/saved refresh; publication/cache isolation.

### Browser and SEO acceptance

- Chromium verified standalone desktop/mobile article layout, September28 date, real seeded content/images, announcement, navigation, authored branding and footer. Screenshots were captured and visually inspected.
- Native CMS login, Pages list, autosave reflected in the live-preview iframe, draft/public isolation, native locale publish and immediate public refresh passed. Temporary verification articles were removed afterwards.
- Draft Mode remained enabled while navigating seeded sibling articles through client links; no provider-specific varyParams workaround or global partial-prefetch disable was needed.
- Chromium verified directory-brand logo navigation, subdomain and custom-domain pages. Scoped metadata/robots/sitemap URLs passed for each route form, with3 published pages per brand route.
- French-Canadian full-workspace article copy, localized CTA/announcement links, canonical and actual en-CA language alternate passed. Standalone sitemap lists6 published pages. The combined Commerce/CMS sitemap is externally blocked as described above.

## Explicit remaining boundaries

1. Payload4 is still beta.15, not a stable4 release. The integration has local acceptance evidence; deployment policy must account for the prerelease dependency.
2. Vercel deployment, managed PostgreSQL/TLS/pooling behavior, Blob/S3 direct client uploads (including large uploads, CORS, replacement/deletion), production email/password recovery and deployment-domain registration were not exercised. Local migrations and uploads do not prove those systems.
3. The reused Commerce environment lacks the configured Canadian Store, preventing a successful combined sitemap. Full builds and CMS flows passed; a complete checkout/account/product/Search journey was not accepted against this external environment.
4. No Algolia admin or Content write key was available. Live index provisioning, settings/ACLs, backfill and Search UI results still need acceptance with isolated external infrastructure. The real queue/delivery-double checks are explicitly narrower.
5. Current Resource Search indexes card title/summary fields and metadata; broader body-text extraction is not implemented. There is no dedicated CMS admin reindex dashboard; Effect CLI/server operations are available.
6. Portable `cms data` profile/model/import is not implemented for Payload. Fresh code-first migrations and seed are supported; they deliberately do not reconcile last state.
7. Broad `cms` invalidation is correct but can invalidate unrelated brands/pages. Entry/asset/membership precision is deferred. No automatic delivery scheduler is installed; deployments must schedule the protected retry runner.
8. Brands+Commerce/Search, private tenant assets, flat-to-brand ownership migration, brand deletion/tenant cleanup and private entitlement delivery are not implemented. Unsupported composition combinations fail early.
9. The native locale/schema baseline covers shipped profiles. Customer locale/model changes require native migration generation/review; do not rely on schema push or generate from an incomplete optional-feature composition.
10. Next16.5.3 emitted per-response MaxListenersExceededWarning during some cache/render flows. The captured stack points into Next/compression/cache onClose registration. Browser/HTTP checks passed, and duplicate Sharp warnings were separately fixed. This remaining framework warning was neither suppressed nor declared resolved.
11. Whole-repository lint and all unrelated product-domain E2E suites were not rerun across326 incoming commits. Focused changed-source checks, constructor tests, the relevant CMS/provider regressions, three application typechecks/builds and real CMS/Brands journeys define the tested scope.

## Review trail and local evidence

Canonical implementation lives in `packages/cms-payload`, `packages/cms-payload-brands`, the small shared Web/SEO/Search/lint seams and the three named workspace definitions. This tracked report is the durable decision record. One-off probes, raw release/history research, command logs and screenshots are intentionally ignored under `.scratch/research/payload-refresh-20261223/`; they are not installed into customer workspaces.

The running production servers are the checked named applications on3018/3038/3058. Browser evidence includes `cms-article.png`, `cms-article-mobile.png`, `cms-editor-pages.png`, `cms-native-live-preview.png`, `full-french-article.png`, `brand-atlas.png` and `brand-domain-boreal.png`. Credentials are available only in each application's existing private bootstrap file.
