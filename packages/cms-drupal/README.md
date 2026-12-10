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

## Optional configuration

| Variable | Purpose |
| --- | --- |
| `DRUPAL_AUTH_URI` | Override the default `/oauth/token` endpoint. |
| `DRUPAL_GRAPHQL_URI` | Override the default `/graphql` endpoint. |
| `CANVAS_SITE_URL` | Override the Canvas backend URL; defaults to `DRUPAL_BASE_URL`. |
| `CANVAS_JSONAPI_PREFIX` | JSON:API path fallback when discovery fails; defaults to `/jsonapi`. |
| `FRAME_ANCESTORS` | Additional origins allowed to embed the frontend, alongside the CMS defaults. |
| `CANVAS_EDITOR_ORIGINS` | Replace Drupal's default editor allowlist. Leave unset to keep the default; an empty value removes the provider origins. |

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

# Check the provider
pnpm --filter @repo/cms-drupal test
pnpm --filter @repo/cms-drupal typecheck
```

`canvas:push` publishes components only. Edit and publish pages and templates in Drupal Canvas.
