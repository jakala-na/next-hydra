# CMS routing with paths

## Contract

The CMS supplies a decoded site-relative path and a separate locale. The web catch-all joins Next.js route segments once. Missing segments and the Next.js draft fallback parameter resolve to `/`. Keep this framework compatibility in [web routing](../../apps/web/lib/cms-routing.ts).

Use the [shared page path schema](../../packages/cms-core/routing.ts) for portable entries and search cards. Contentful uses the same validation before redirecting an authenticated preview and mapping an index record. Preserve the preview origin check. External URLs, assets, query strings and fragments belong to link handling.

| Stored path | Result |
| --- | --- |
| `/` | Site root |
| `/home` or `/homepage` | Ordinary page or CMS alias |
| `/guides/été` | Decoded nested page |
| `/fr-FR/guide` or `/fr-fr/guide` when French is configured | Reject the locale prefix regardless of case |
| `/guides/fr-FR` or `/fr-FR-guide` | Ordinary page |
| `guide`, `//host`, `/a//b`, `/guide/`, `/a/../b` | Reject ambiguous or relative paths |
| `/api/draft`, `/a?b`, `/a#b`, `/a%2Fb` | Reject reserved routes, URL suffixes and encoded input |

[Cache invalidation](../../packages/cms-core/invalidation.ts) uses `revalidatePath` for each distinct valid Contentful or Contentstack page path across all configured locales, including fallbacks. [Internal paths](../../packages/i18n/routing.ts) use next-intl’s `routing.locales` for the `[locale]` segment. An English domain, an omitted prefix and a custom `/en` prefix can all resolve to `/en-US/guide`. CMS locale codes only identify content. Shared `entry:<id>` and `asset:<id>` tags expire references across locales and cover the old URL after a move or removal. Sitemap, navigation and announcement queries retain membership tags.

[Autocomplete and result cards](../../packages/search/autocomplete-routing.ts) use the same localized URL builder. The default root links to `/`, the French root to `/fr-FR` and a French article to `/fr-FR/guides/été`. Store paths without language prefixes in [Algolia](../ctfl-search/spec.md).

## Provider behavior

| Provider | Request for `/` | Request for `/guides/care` |
| --- | --- | --- |
| Contentful | Query `path = "/"` | Query `path = "/guides/care"` |
| Contentstack | Query `url = "/"` | Query `url = "/guides/care"` |
| Drupal | Ask Drupal for the root in the selected language | Ask Drupal for the alias in the selected language |

Contentful and Contentstack provisioning verify a published root. The [Contentful migration](../../packages/cms-contentful/migrations/scripts/2026-12-23-120000-validate-page-paths.ts) adds [RE2-compatible patterns](https://www.contentful.com/help/fields/available-validations/regular-expression/) and uniqueness to the required localized path on each routable type. The application checks configured locales at runtime because the site's languages can change independently of the CMS model. Use a distinct path for every page and article in a locale. The portable importer and web resolver check across types.

### Drupal

Drupal owns [inbound root resolution](https://api.drupal.org/api/drupal/core!lib!Drupal!Core!PathProcessor!PathProcessorFront.php/class/PathProcessorFront/11.x) through `system.site:page.front`. The [base recipe](../../apps/drupal/recipes/next-hydra-base/recipe.yml) sets `/homepage`. The [importer](../../packages/cms-drupal/content/write.php) sets the selected entity's internal path for the default locale's root. Canvas receives a localized request path. The GraphQL fallback receives the unprefixed path and language code.

The root follows the front-page setting. An entity link keeps its Drupal alias when the setting changes. Both URLs may serve the same entity. Use the alias Drupal supplies for canonical links and sitemap rows. The Drupal search adapter extracts the decoded path from an absolute or localized URL, removing the origin, language prefix, query and fragment. Preserve query strings and fragments on ordinary navigation links.

## Rollout and verification

1. Move any previous homepage override into the CMS. Set the desired entry's path or URL to `/` in Contentful or Contentstack, or select the front page in Drupal. Update literal links to moved content.
2. For existing Contentful spaces, review the migration plan, apply the validation migration and check previously published entries for invalid or conflicting routes. Dry-run the backfill and reindex corrected records.
3. Verify localized roots and nested pages in imports, previews, cache invalidation, search results and autocomplete. Test actual paths using locale fixtures.
4. Switch Drupal between a node and a Canvas front page. Revalidate the internal locale roots through the [frontend cache endpoint](../../packages/next-config/README.md#cache-revalidation). Confirm both aliases still reach the original entities and the canonical links match the sitemap.
