# @repo/cms-drupal

Drupal provider for `@repo/cms`.

Supports Canvas, page and content templates, multilingual content and navigation, draft previews, automatic cache revalidation, and optional Commerce integration.

## Setup

Run these commands from an installed workspace with the Drupal provider selected. For development in this repository, first follow [Named workspaces](../../workspaces/README.md).

1. Provision Drupal using DDEV. pnpm runs the command in `apps/cli`, so the relative output path below writes `apps/cli/.env.drupal.local`:

   ```bash
   pnpm --filter cli cli cms provision --app-directory ../drupal \
     --output .env.drupal.local
   ```

2. Provisioning generates GraphQL files after applying the selected recipes, then writes a new `0600` dotenv file with the Drupal URL, viewer and previewer credentials, and revalidation secret. Load it into the web application's environment using [`.env.example`](.env.example) as a guide. The output file must not already exist.

   To publish the same keys to the linked web project instead, use `--store vercel` with repeatable `--environment` flags, as for the other providers. A DDEV site URL resolves only on this machine, so Vercel publication requires `--base-url` with a public HTTPS origin that routes to this Drupal site, such as a tunnel. The command checks it before installing. Existing keys are refused unless you pass `--overwrite`. `REVALIDATION_SECRET` is shared with other providers' revalidation; overwriting it requires updating them too. Then set `DRUPAL_FRONTEND_URL` in Drupal to the deployed storefront origin.

3. Start the frontend with system certificates enabled for local DDEV HTTPS:

   ```bash
   NODE_OPTIONS=--use-system-ca pnpm --filter web dev
   ```

Refresh the schema after changing the installed model with `pnpm --filter cli cli cms generate --env-file /path/to/runtime.env`. For hosted Drupal, pass the hosted runtime ENV file instead. You can also run the package's `generate` command with its own environment settings. Generate before building and include the resulting schema and types in the workspace source used by CI. Keep credentials out of version control.

For Acquia, set `DRUPAL_FRONTEND_URL` in Drupal's runtime environment and optionally `DRUPAL_REVALIDATE_URL` for an internal callback address. In the frontend deployment, set `DRUPAL_BASE_URL` to Drupal's public URL and `NEXT_PUBLIC_WEB_URL` to the frontend's public URL. See [Acquia setup](../../apps/drupal/README.md#deploy-to-acquia).

Published GraphQL queries use [Drupal automatic persisted queries](../../apps/drupal/README.md#automatic-persisted-queries). Only hash lookups that fit in the URL use GET. Registration, long requests, mutations and previews use authenticated POST. If Drupal rejects anonymous reads with HTTP 401, 403 or 405 or reports `PersistedQueryNotSupported`, the client falls back to authenticated queries for its lifetime.

## Optional configuration

| Variable | Purpose |
| --- | --- |
| `DRUPAL_PUBLIC_FILES_URL` | Optional public file base URL for Next Image, including the path prefix when Drupal serves assets from a CDN. |
| `DRUPAL_AUTH_URI` | Override the default `/oauth/token` endpoint. |
| `DRUPAL_GRAPHQL_URI` | Override the default `/graphql` endpoint. |
| `CANVAS_SITE_URL` | Override the Canvas backend URL; defaults to `DRUPAL_BASE_URL`. |
| `FRAME_ANCESTORS` | Additional origins allowed to embed the frontend, alongside the CMS defaults. |
| `CANVAS_EDITOR_ORIGINS` | Replace Drupal's default editor allowlist. Leave unset to keep the default; an empty value removes the provider origins. |

Published CMS reads use a 15-minute background refresh by default. Drupal invalidates tags immediately in either mode. Load a page, publish an edit and verify HTTP 200 from `POST /api/revalidate` and the updated page. To reduce background reads, set `CMS_CACHE_MODE=webhook` on that frontend and redeploy for a 24-hour fallback. Publish again and confirm `"cacheMode": "webhook"` in the response. If delivery stops, restore `CMS_CACHE_MODE=timed` and redeploy.

Published Canvas templates and pages have separate cache entries. Each keeps its Drupal tags. Shorter lifetimes and uncacheable responses from Drupal take precedence over the shared profile. The template cache holds the localized component tree so request-specific application slots render independently. Drafts bypass published reads, including the latest article list.

For Canvas and GraphQL pages with more than 128 distinct tags, the provider groups node, Canvas page and media IDs by entity type, largest group first. Keep entity list revalidation enabled for those types. Run `ddev drush php:script scripts/cache-tags` on existing installations to add the media and menu targets. If the tags still exceed the limits, the page skips caching.

For framing settings, use comma-separated HTTP(S) origins, including ports where needed, without paths or wildcards. Set them in the frontend environment and restart or redeploy after changes.

For unsaved Drupal form previews, set `GRAPHQL_COMPOSE_PREVIEW_URL` in Drupal to the frontend's `/api/drupal-preview` URL. Preserve the preview UUID, token, and language placeholders in the configured URL.

## Search engines

Drupal's Metatag module supplies each page's title, description and sharing tags. Canvas sends them with every page, including the landing pages that GraphQL renders. Editors change them under **SEO and search** on landing pages and articles, and under **SEO settings** on Canvas pages. [Search engines](../../apps/drupal/README.md#search-engines) lists the defaults.

The sitemap lists published Canvas pages, articles and landing pages through GraphQL. Drupal's `cms_pages` module adds Canvas pages to GraphQL, and GraphQL Compose's Metatags module tells the sitemap which pages are hidden. Pages with a `noindex` robots tag are left out, and so are translations of a page whose original language is unpublished. To include another content type, enable edges for it in Drupal's GraphQL Compose settings and add its list to `pageLists` in `lib/sitemap.ts`. See [`@repo/seo`](../seo/README.md) for canonical and language links.

## Development commands

```bash
# Refresh the GraphQL schema and generated types
pnpm --filter @repo/cms-drupal generate

# Preview Canvas components locally
pnpm --filter @repo/cms-drupal canvas:workbench

# Validate and publish Canvas components
pnpm --filter @repo/cms-drupal canvas:validate
pnpm --filter @repo/cms-drupal canvas:push

# Prepare generated files for a direct package check
pnpm --filter @repo/cms-drupal typegen

# Check the provider
pnpm --filter @repo/cms-drupal test
pnpm --filter @repo/cms-drupal typecheck
```

The workspace typecheck generates the registry, metadata manifest and prop types under `.canvas/` for the selected components. Keep the GraphQL schema and `gql/graphql-env.d.ts` in source control.

`canvas:push` publishes components only. Edit and publish pages and templates in Drupal Canvas.

## Article card images

Set the focal point on the image in the media library. The `article_card` style crops to 16:10 up to 2304 × 1440 (three times a 768 px card). The recipe uses Focal Point with [the no-upscale patch](https://www.drupal.org/project/focal_point/issues/3048398) and selects **Don’t upscale but still crop**. GraphQL lists request the style through `variations`. Canvas cards read the same derivative through the computed `article_card` media field. Article details use the full image.

The Crop module changes the derivative URL when the focal point moves. Preserve its query string, including `h` and `itok`, in any CDN cache key. Media saves invalidate the storefront data. Next Image uses the returned dimensions and the component’s `sizes` to serve responsive widths.

## Headless rendering

The renderer uses Canvas JSON render documents. Entity references expose `__type`, `__url` and Drupal field names. Define nested fields in `dataDependencies.entityFields` in each component's YAML. The type generator reads those expressions and uses Workbench mocks for scalar examples. Run `canvas:typegen:check` after generating types.

The proxy forwards the actual preview URL to the SDK. Draft routes redeem assertions before mapping the language to a frontend locale. Template and pattern editors can render a detached tree. Library thumbnails use the first Workbench mock when available, then the Drupal default preview. Saved patterns come from Drupal. These previews require an active Canvas draft.

The CMS page metadata adapter reads the same Canvas response as rendering. Public canonicals and translation links use the web origin. The sitemap queries published GraphQL connections by language and omits the internal site shell.

Search API can return an absolute URL. The search adapter extracts its decoded path, dropping the query, fragment and any site language prefix before building a search card. Autocomplete and result cards add the selected language once.

Choose the default front page in Drupal under Configuration → System → Basic site settings. The web app requests `/` in the selected language. A link to `/` follows the current front page. An entity link keeps its Drupal alias even when you change the front page.

Changing this setting does not publish an entity. To apply the change immediately, send an authenticated `POST /api/revalidate` with each installed locale's internal root path, for example `{"paths":["/en-US","/fr-FR"]}`. Include the default locale even when its public URL is `/`. See [cache revalidation](../next-config/README.md#cache-revalidation).
