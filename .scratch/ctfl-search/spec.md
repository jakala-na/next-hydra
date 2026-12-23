# Contentful + Algolia search

## Decision

Contentful owns the signed cache receiver and the shared `cms webhooks` command. Selecting Algolia adds a second receiver in the existing web application, a webhook definition and the `search reindex` command. The project owns the mappings as TypeScript. No additional deployment, Contentful editor app, database, dependency tracking, queue or scheduled sync is required.

```text
Contentful Entry event → POST /api/cms/search-index ─┐
                                                     ├→ published GraphQL read → mapping → scoped Algolia batch
CLI search reindex [--locale …]                     ─┘
```

## Publication semantics

Each published, routable translation owns one result in the environment’s shared Content index. Use all workspace locales by default. Only the published entry is reindexed. A reference is a snapshot taken when its parent is indexed.

| Action | Expected result |
| --- | --- |
| Publish an article or landing page | Replace the record under its stable space, environment, entry and locale ID. A changed URL retains that ID. |
| Publish a referenced block, SEO entry, taxonomy term or asset | Leave the parent's record unchanged. An independently searchable child updates its own record. |
| Republish the parent or explicitly reindex it | Read the current published values of the selected references. |
| Unpublish | Remove unpublished translations after confirming absence. Keep any translation republished since the event. |
| Fail to read published data | Report failure and leave the previous record intact. A publish still propagating to Delivery should be retried. |

Use the [shared indexer](../../packages/cms-contentful/search/indexer.ts) and [published field selections and mappings](../../packages/cms-contentful/search/mappings.ts) for both entry points. The starter article includes its title, summary, public path, optional linked image and plain Rich Text body. Landing pages include title and path. The homepage resolves to `/`. Render the existing Content card and search title, summary and body in that order.

A project can select one or two explicit hops such as `page → seo → description` or `page → taxonomy group → topics → name` after adding those fields to its schema. The starter does not have SEO or taxonomy entries. Keep facet controls and taxonomy model changes outside this delivery. The per-type field selection in `ych-commerce/tools/algolia` is the reference for future extensions.

Both entry points use `ALGOLIA_MAX_RECORD_BYTES` for the UTF-8 size of each serialized record. Default to 10,000 bytes and accept integers from 1 to 100,000. Keep required fields intact and fit the summary, image description and body into the remaining space in that order. Dry runs apply the same budget.

## Page paths

Apply the [CMS routing contract](../cms-routing/spec.md) to imports, Contentful preview destinations, indexing and decoded Content cards. A record carries the exact decoded path and a separate locale. The web route, CLI and cache invalidation use that same path. An invalid path fails the affected batch before an Algolia write. Neither the indexer nor the UI rewrites aliases to `/`.

Autocomplete and result cards share [content link generation](../../packages/search/autocomplete-routing.ts). With French enabled, the path `/` links to `/fr-FR` and `/guides/été` links to `/fr-FR/guides/été`. Adding a language prefix to the stored path would localize it twice. Product results still use the storefront's product prefix and slug.

Provisioning applies a separate [path validation migration](../../packages/cms-contentful/migrations/scripts/2026-12-23-120000-validate-page-paths.ts). For existing spaces, review `cms migrate plan`, run `cms migrate`, check previously published paths and run a dry reindex before writing. Contentful validates uniqueness on each type. An article and a landing page can still conflict. The portable importer and web resolver reject such collisions. The indexer reads the published entry by ID and does not query the other type to prove uniqueness.

## Localized search

Drupal filters by `search_api_language`. Contentstack filters by environment and `publish_details.locale` and restricts search to localized attributes. Contentful uses one record per locale, so the existing `locales` filter isolates both matching text and the displayed card. Use a separate Content index for each environment. Keep localized paths free of the site's locale prefix.

- Each signed event reads the same entry for all workspace locales, up to four reads at a time. A single-entry repair uses the same query and mapper. Collect all changes before writing a single batch. A failed locale read prevents partial writes.
- Published pages and search opt into [GraphQL locale-based publishing](https://www.contentful.com/developers/docs/references/graphql/locale-handling/). Honor configured field fallback for published locales. An English update may refresh the fallback summary of a French article while preserving the last published French title. Draft edits stay out of search.
- Check entry publication freshness across translations. An older sibling translation is valid. When the event provides `sys.fieldStatus`, retry if the published results disagree. A publish without locale status alone cannot remove an absent sibling. On unpublish, remove confirmed missing translations and leave visible ones alone.
- For a fresh unpublish without locale status, a missing sibling can mask a stale response for the withdrawn translation. Request a retry for ambiguous mixed results in the first ten seconds. After that window, accept mixed results as a partial withdrawal. Repair any missed removals with `--entry`.
- Backfill each locale and type with independent pagination. Allow repeated `--locale` flags with either `--type` or `--entry`. Validate selections before reading Contentful. Keep starter import and preview setup scoped to the default locale.

## Shared webhook provisioning

Use the gateway planner and Contentful Management API adapter merged in [PR #95](https://github.com/jakala-na/next-hydra/pull/95). The [Contentful recipe](../../packages/cms-contentful/registry.json) composes the [invalidation definition](../../packages/cms-contentful/cli/invalidate-webhook.ts) and, when Algolia is installed, the [search definition](../../packages/cms-contentful/search/webhook.ts). Each definition owns its ID, route, topics and verification instructions. The planner owns environment filters, naming, ownership checks, signing and writes. Gateway files contain no secrets or arbitrary paths.

```json
{
  "project": "store",
  "gateways": [
    { "id": "production", "environment": "master", "origin": "https://www.example.com", "webhooks": ["invalidate", "search-index"] },
    { "id": "staging", "environment": "staging", "origin": "https://staging.example.com", "webhooks": ["invalidate", "search-index"] },
    { "id": "portal", "environment": "master", "origin": "https://portal.example.com", "webhooks": ["invalidate"] }
  ]
}
```

One plan covers five direct webhooks. Each gateway selects a nonempty set of installed IDs. Omission defaults to `invalidate` for compatibility. Reject duplicates, unavailable IDs and duplicate destinations before contacting Contentful. `enabled: false` disables every selected hook on that gateway.

| Definition | Name and x-cms-gateway marker | Receiver | Events |
| --- | --- | --- | --- |
| invalidate | `cms.<project>.<gateway>` | `/api/cms/invalidate` | Entry and Asset publish, unpublish, delete |
| search-index | `cms.<project>.<gateway>.search-index` | `/api/cms/search-index` | Entry publish, unpublish |

Use one inventory and one signing plan per space, and validate each physical environment once. Preserve the existing space key. Plan by default, apply sequentially, retain omitted hooks unless `--prune` is selected and limit pruning to owned hooks for this project. `--refresh` rewrites desired hooks. Both receivers verify signed requests and bound duplicate delivery on each running instance. Cache invalidation can expire a parent's tags without reindexing that parent. Indexing never walks incoming links.

## Setup and operations

1. Use the existing `cms provision` and `search provision`. Web uses the Delivery token, space signing secret and write key scoped to the provisioned Content index. Keep management and Algolia admin credentials in the CLI.
2. Deploy the receivers and preview all gateways in one space with `cms webhooks --config <absolute-path-to-gateways.json>`. Review the plan, then add `--apply`. Confirm a real publish on every enabled destination.
3. Run `search reindex` to backfill all published root types. `--type article` or `--type landingPage` limits the scan. `--entry <id>` repairs a single record, including missed removals. `--dry-run` reads and maps without contacting Algolia. Bulk scans never clear the index or prune absent IDs.
4. Web acknowledges after Algolia accepts the batch. The CLI waits for each task and reports counts. Repeated writes target the same ID. Overlapping requests can race and webhook retries are finite. Use explicit reindexing for recovery without republishing CMS content.

See [the setup guide](../../packages/cms-contentful/README.md#algolia-search) and [the composed workspace](../../workspaces/cms-contentful-algolia/next-hydra.json).

## Acceptance

- Verify that cache invalidation revalidates localized routes and shared references, the CLI and webhook reject invalid paths, and autocomplete and result cards agree on default and translated roots.
- Plan and apply the model on a new space and an existing baseline. Preserve compatible field validations, surface conflicting patterns before writes and recover a lost migration receipt without editing the types again.
- A signed publish and single-entry CLI repair produce identical records. A forged signature, wrong environment or child publish causes no write.
- Confirm fieldless removal, delayed publication, stale removal, read failure and writer failure. Check scoped batch requests and CLI task completion.
- Verify English and French results, field fallback, absent translations, partial unpublishing, failed locale reads, locale-filtered repair, and single-locale installations.
- Verify paginated and type-limited backfills, conflicting selectors, dry runs, managed webhook creation, repeat application, ownership and signing conflicts.
- Verify one plan for five hooks, invalidation-only defaults, search-only selection, invalid selections, repeat application, pruning one hook and retries after a failed delivery.
- Verify composition for editorial, Shopify and commercetools with and without Search. Preserve Drupal and Contentstack behavior. Run the CLI and web checks in a freshly composed Contentful + Algolia workspace.
