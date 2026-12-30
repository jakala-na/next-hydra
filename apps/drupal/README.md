# Drupal Backend App

This app provides the Drupal backend, Canvas configuration, GraphQL API, OAuth consumers, preview integration, and cache revalidation for the Drupal demo.

## Prerequisites

- Docker or another DDEV-compatible container provider
- [DDEV](https://ddev.com/)
- Node.js and pnpm versions required by the repository
- [Acquia CLI](https://docs.acquia.com/acquia-cloud-platform/add-ons/acquia-cli) for Acquia operations

Portless and DDEV both use host ports 80 and 443 by default. This project's `.ddev/config.yaml` pins the DDEV router to 8080 and 8443, leaving the standard ports to Portless. Drupal is available at `https://drupal-hydra.ddev.site:8443`.

## Install locally

Run the installer from the DDEV project directory against a fresh local database:

```bash
cd apps/drupal
ddev install
```

The command installs Composer dependencies, installs Drupal, applies the selected recipes, creates the OAuth consumers, configures revalidation, rebuilds permissions, and reports the path to a private runtime ENV file with mode 0600. Run `ddev drush uli` for a one-time login link. The local administrator login is `admin` / `admin`. It applies `recipes/next-hydra-editorial` for a CMS-only project, or `recipes/next-hydra-commerce` when Commerce is installed. Both include the shared base recipe and import their own homepage content.

Load the generated runtime ENV file into the web environment:

```dotenv
DRUPAL_BASE_URL="https://drupal-hydra.ddev.site:8443"
DRUPAL_PREVIEWER_CLIENT_ID="..."
DRUPAL_PREVIEWER_CLIENT_SECRET="..."
DRUPAL_VIEWER_CLIENT_ID="..."
DRUPAL_VIEWER_CLIENT_SECRET="..."
REVALIDATION_SECRET="..."
```

If you ran `ddev install` directly, generate the GraphQL files before the first web build with `pnpm --filter cli cli cms generate --env-file /path/to/runtime.env`. The workspace CLI's `cms provision` command runs this step automatically and publishes the credentials through `--output` or `--store vercel`.

After replacing an existing database, stop the frontend, update these credentials, and remove its generated `apps/web/.next` directory before restarting. This discards development fetch caches and content from the previous installation.

Start the Portless-managed frontend in DDEV-compatible mode from your project root:

```bash
pnpm --filter @repo/drupal dev:web
```

Open Drupal with:

```bash
cd apps/drupal
ddev launch
```

## Automatic persisted queries

The base recipe enables Automatic Persisted Queries (APQ) on the GraphQL Compose server. Published reads use anonymous GET requests with a query hash and variables. When Drupal has no matching query, the viewer registers the full query by authenticated POST. Keep both OAuth clients configured. Previews always use the previewer token and POST.

For an existing installation, enable `automatic_persisted_query` with weight `0` under `persisted_queries_settings` in `graphql.graphql_servers.graphql_compose_server`. Grant the anonymous role `execute graphql_compose_server persisted graphql requests` and retain its public content and media access. Do not grant it arbitrary GraphQL requests or bypass access. Keep the viewer and previewer permissions for authenticated queries. Deploy the updated CMS Navigation module, rebuild Drupal caches and restart the frontend so existing clients retry APQ. Verify that anonymous requests with query text receive HTTP 403.

### Shared HTTP caches

APQ works without a CDN. By default Drupal keeps its existing HTTP cache policy. To allow a shared cache to reuse anonymous hash lookups at `/graphql`, set `DRUPAL_GRAPHQL_CACHE_MAX_AGE` on Drupal to a positive number of seconds, for example `60`, and rebuild Drupal caches. The override applies only to GET requests without cookies, authorization or query text. Drupal can still veto caching, including on hash misses.

Use the complete query string in the cache key, including variables and extensions. Respect `Vary` and `Cache-Control`, and bypass authenticated requests. Purge affected responses **before** sending frontend revalidation. Otherwise the next render can cache an old CDN result beyond the HTTP lifetime. Leave the override unset until your deployment coordinates purges. No CDN purge service is included.

## Start an existing local site

Use the normal update flow when the local database is already installed:

```bash
cd apps/drupal
ddev start
ddev composer install
ddev drush updatedb --yes
ddev drush cache:rebuild
```

## Configure preview and revalidation

Browser previews use the configured Portless HTTPS origin. The Drupal package's `dev:web` command asks Portless to use application port 3001 and starts Next.js on `0.0.0.0`, so Drupal can reach it directly at `http://host.docker.internal:3001/api/revalidate`.

The web proxy uses Nosecone for its framing policy. Drupal supplies the configured Canvas site origin through `@repo/cms/security`; `CANVAS_EDITOR_ORIGINS` can override the editor allowlist. The frontend's own origin is always allowed.

Keep `REVALIDATION_SECRET` in `apps/web/.env.local` equal to the secret generated by `ddev install`. The DDEV-to-host callback is local HTTP and carries that secret in its query string; the Next.js route still validates it. Browser preview remains HTTPS. Because the development server listens on every host interface, keep a host firewall enabled.

Port 3001 is fixed only for `dev:web`, so only one workspace can run that DDEV-compatible command at a time. Do not pin another app to the same port simultaneously. The regular `pnpm --filter web dev` command retains Portless's dynamic application ports. Configure saved and unsaved browser preview URLs to the workspace's actual Portless origin; the fixed port is only for the container callback. Hosted environments should configure their frontend and revalidation URLs with the Drupal-enabled Vercel project URL.

To override local URLs, add these to `.ddev/config.local.yaml`, using your workspace's Portless origin, then run `ddev restart`:

```yaml
web_environment:
  - DRUPAL_FRONTEND_URL=https://web.cms-drupal.localhost
  - DRUPAL_REVALIDATE_URL=http://host.docker.internal:3001/api/revalidate
```

## Configure Algolia Content indexing

Run provisioning from the composed workspace's `apps/cli` directory with your deployment locales and provisioning credentials:

```sh
pnpm cli search provision --env-file .env.algolia.provision.local --locale en-US --locale fr-FR --store local --output .env.algolia.runtime.local
```

The output file includes the three CMS values below alongside the search credentials. For DDEV, put them in the Drupal app's ignored `.ddev/config.local.yaml` under `web_environment`, then run `ddev restart` and `ddev drush cr`. Hosted Drupal needs the same variables in its backend environment. Use local output for this manual setup: Vercel sensitive keys cannot be copied back out. This replaces the previous `ALGOLIA_DRUPAL_WRITE_API_KEY` variable; rename existing deployment configuration when updating.

When Algolia Search is selected, `ddev install` also runs `ddev install-search`. Its `scripts/prepare-search.sh` installs the local recipe package through Composer and Drupal's recipe-unpack plugin; Drush then applies the recipe. It installs Search API and Search API Algolia with a `Content` index for published Articles and Landing Pages. Commit the resulting `composer.json` and `composer.lock` in your application. A CMS-only installation without Search does not include these modules or credentials. Make all three runtime values available to Drupal before indexing:

```dotenv
ALGOLIA_APPLICATION_ID=""
ALGOLIA_CONTENT_WRITE_API_KEY=""
ALGOLIA_CONTENT_INDEX_NAME="content"
```

Use a dedicated Algolia key restricted to the exact Content index with `search`, `browse`, `addObject`, and `deleteObject` permissions. The backend browses split records during updates and deletions, so `browse` is required even when your content fits in a single record. Add `listIndexes` only when editors need the Search API connection-status view. Do not give Drupal the Algolia Admin API key in a hosted environment.

Drupal owns Content selection, translation tracking, publication filtering, and record delivery. The search provider provisioning command owns the Algolia index settings. `@repo/cms-drupal` translates Drupal's flat records into the shared Content result contract when the application searches them.

DDEV keeps the Content index read-only, even with valid credentials or an imported database. For controlled, safe testing with remote search, set `read_only` to `FALSE` in `docroot/sites/settings/integrations/algolia.settings.php` and run `ddev drush cr`. Restore `TRUE` and rebuild caches when finished. Frontend search remains available against existing Algolia records.

Outside DDEV, or after explicitly opting in locally, new Content saves are indexed directly after the request. Drupal cron drains work still marked pending. Operators can inspect or drain that backlog explicitly:

```bash
ddev drush search-api:status content
ddev drush search-api:index content
```

After configuring the credentials and index name, rebuild the tracker before the initial backfill. This also recovers content created while the recipe still had placeholder Algolia credentials:

```bash
ddev drush search-api:rebuild-tracker content
ddev drush search-api:index content
```

Search API directly indexes later saves and publication changes, removes deleted records, and retains cron as backlog recovery. However, Search API Algolia can catch a delivery error, log a warning, and still report the items as processed. An empty backlog therefore does not prove every write reached Algolia, and cron will not automatically retry those acknowledged failures. Monitor Drupal's logs; after fixing a delivery failure, rebuild the tracker and reindex using the commands above, then verify the affected records in Algolia. Failed deletions may require explicit removal of stale records from Algolia.

## Deploy to Acquia

### 1. Prepare the Acquia application

1. Create the Acquia application and target environment.
2. Create or select the Drupal database for that environment.
3. Use MySQL 8.0 when it is available. The project includes Acquia's supported MySQL 5.7 compatibility driver for legacy environments.
4. Set the environment PHP version to 8.3.
5. Configure the target environment to deploy branches.
6. Create an automation user with SSH access to the application.
7. Add the automation user's RSA public key to Acquia.
8. Create an Acquia Cloud API key and secret for the automation user.

Set these variables in the Acquia environment, available to both Drupal web requests and Drush. Configure them during provisioning or manually before installation:

| Name | Value |
| --- | --- |
| `DRUPAL_FRONTEND_URL` | Public frontend origin, such as `https://demo.example.com`; used for Canvas and browser previews. |
| `DRUPAL_REVALIDATE_URL` | Optional full HTTP(S) callback URL for an internal address; defaults to `DRUPAL_FRONTEND_URL` plus `/api/revalidate`. |

Drupal reads these directly in `settings.php`. Both accept HTTP or HTTPS for local development. Rebuild Drupal caches after changing them.

### 2. Configure GitHub

Create a GitHub Actions environment named `acquia-drupal`. Restrict it to the branches and reviewers permitted to deploy Drupal.

Add these environment secrets:

| Name | Value |
| --- | --- |
| `ACQUIA_API_KEY_ID` | Acquia Cloud API key ID |
| `ACQUIA_API_KEY_SECRET` | Acquia Cloud API key secret |
| `ACQUIA_SSH_PRIVATE_KEY` | Private key for the Acquia automation user |
| `ACQUIA_SSH_KNOWN_HOSTS` | Trusted SSH host keys for the Acquia Git and application hosts |

Add this environment variable:

| Name | Value |
| --- | --- |
| `ACQUIA_ENVIRONMENT_ALIAS` | Acquia CLI alias such as `myapp.dev` or `myapp.prod` |

Keep the matching SSH public key on the Acquia automation user.

### 3. Deploy Drupal

If Algolia Search is selected and you have not run `ddev install-search`, prepare its dependencies locally before deploying. This needs PHP and Composer, but no DDEV or database:

```bash
cd apps/drupal
composer install
bash scripts/prepare-search.sh
```

Commit the resulting `composer.json` and `composer.lock` so the deployment installs the same dependencies.

Push a Drupal-affecting change to `main`. The `Deploy Drupal to Acquia` GitHub Action uses Turbo's affected selection, builds the Acquia artifact, pushes it to the configured environment, and waits for the deployed dependencies and update hooks to match. Database updates and a cache rebuild run automatically. A failed SSH connection or Drush command fails the deployment.

To force a deployment, open **Actions → Deploy Drupal to Acquia → Run workflow** in GitHub.

To deploy from the repository root with your local SSH key:

```bash
acli auth:login
ssh-add /path/to/acquia-automation-key
ACQUIA_ENVIRONMENT_ALIAS=myapp.dev \
  pnpm exec turbo run deploy:acquia --filter=@repo/drupal
```

Build and inspect an artifact locally without pushing it:

```bash
acli push:artifact myapp.dev \
  --dir=apps/drupal \
  --no-push \
  --no-interaction
```

### 4. Install a fresh Acquia environment

For the first deployment to an empty environment, skip database updates explicitly. Run both commands from the workspace root.

```bash
ACQUIA_ENVIRONMENT_ALIAS=myapp.prod pnpm --filter @repo/drupal deploy:acquia --artifact-only
bash apps/drupal/scripts/bootstrap_acquia.sh myapp.prod
```

Pass the exact target alias. The script asks for confirmation and stops if Drupal is already installed.

The script initializes the environment's persistent `secrets.settings.php`, installs Drupal, applies the base or Commerce recipe and the optional Search recipe, creates the OAuth consumers, configures revalidation, rebuilds permissions, and clears caches. When Search is selected, missing Search dependencies stop bootstrap before database installation. It writes the generated frontend credentials to `next-hydra-bootstrap.env` in the environment's persistent private files directory.

Retrieve that file through an Acquia SSH session and add its values to the Drupal-enabled Vercel project. Also configure:

```dotenv
DRUPAL_BASE_URL="https://your-drupal-domain.example"
NEXT_PUBLIC_WEB_URL="https://demo.example.com"
```

Delete `next-hydra-bootstrap.env` from Acquia after storing the credentials securely.

On the frontend, `DRUPAL_BASE_URL` configures the Drupal backend and default Canvas framing origin. Set `CANVAS_SITE_URL` only if Canvas uses a different backend URL. `NEXT_PUBLIC_WEB_URL` is the frontend's own public origin. Keep `REVALIDATION_SECRET` equal on both sides, then redeploy the frontend.

### 5. Maintain the hosted site

When upgrading a site that predates article card crops, deploy Drupal first. Run `drush updatedb -y` and `drush cache:rebuild` (both run during the Acquia deployment). The CMS Pages post-update enables Focal Point and GraphQL Compose Image Styles, adds the `article_card` style and updates the standard media widgets and Canvas card mapping. Existing content stays in place.

Before deploying the storefront, verify with the Drupal viewer that the GraphQL `Image` type exposes `variations` and `ImageStyleAvailable` includes `ARTICLE_CARD`. The previous storefront can run against the upgraded schema. The new storefront requests the style in its route query, so a missing field can prevent even the homepage from rendering.

- Let routine deployments run Drupal database updates and rebuild caches.
- Apply the recipe only when installing a fresh environment.
- Deliver changes for installed environments through update hooks or an explicit configuration deployment process.
- Rotate OAuth secrets and the revalidation secret through the appropriate Drupal, Vercel, Acquia, and GitHub settings.

## Content recipes

The base recipe (`recipes/next-hydra-base`) installs the demo content model and integration configuration:

- Landing page and Article content types
- Canvas components, page templates, and an Article full content template
- GraphQL Compose schema configuration
- Preview and revalidation configuration
- Previewer and viewer OAuth consumers

The Editorial recipe (`recipes/next-hydra-editorial`) adds the Paragraph and Canvas homepages with a hero and featured articles. The Commerce recipe (`recipes/next-hydra-commerce`) adds the product collection definitions and imports those same homepages with a hero, product collection, and featured articles. It does not create separate catalog sample pages. Both variants preserve the homepage UUIDs, aliases, translations, and Home menu link. Product data comes from the selected Commerce provider rather than a Drupal product content type.

Choose one top-level recipe for a fresh installation. The shared base recipe deliberately excludes the homepages and their Home menu link: Drupal imports dependent recipes first and skips existing content UUIDs, so Commerce cannot override a homepage already imported by the base recipe. On an existing site, edit the homepage to add the product collection; reapplying a recipe does not update existing homepage content.

The optional Search recipe (`recipes/search-algolia`) installs Search API and its Algolia backend, with configuration for publishing Content records to Algolia.

## Search engines

The base recipe installs Metatag with these defaults:

| Tag | Canvas pages | Articles | Landing pages |
| --- | --- | --- | --- |
| Title | The title and site name | The title and site name | The title and site name |
| Description | The page's description | The summary | None |
| Open Graph image | The page's image | The image | None |

They are the `metatag.metatag_defaults.*` files in `recipes/next-hydra-base/config`, one per content type. Keep them per type instead of changing Metatag's own **Content** default: Drupal imports translations of that one, which would replace the pattern on translated pages.

To hide an article or landing page from search engines, open **Advanced** under **SEO and search** on its **Edit** form and select the `noindex` robots option. The page also leaves the sitemap. The Canvas editor does not offer this option on Canvas pages and cannot save it on articles.

Reinstall a site that was installed from an earlier version of the recipe. Without the site name, slogan and footer menu in its GraphQL schema, every storefront page fails. If such a site already has those, it still needs the metatag modules and GraphQL lists, or its sitemap fails. Back up the database, then run:

```bash
ddev composer install
ddev drush pm:install cms_pages graphql_compose_metatags metatag metatag_open_graph --yes
ddev drush config:set graphql_compose.settings entity_config.canvas_page.canvas_page.enabled true --input-format=yaml --yes
ddev drush config:set graphql_compose.settings entity_config.canvas_page.canvas_page.edges_enabled true --input-format=yaml --yes
ddev drush config:set graphql_compose.settings entity_config.node.landing_page.edges_enabled true --input-format=yaml --yes
ddev drush cache:rebuild
```

Then add a **Meta tags** field named `field_meta_tags` to each content type, and copy the default patterns above at `/admin/config/search/metatag`.

## Update the Drupal schema

After changing the Drupal content model:

1. Export the dependency-closed configuration into the base or Commerce recipe according to which capability owns it.
2. Reinstall a fresh local site and verify that the recipe applies successfully.
3. Regenerate the frontend Drupal schema from the repository root:

   ```bash
   pnpm --filter @repo/cms-drupal generate
   ```

4. Run the repository checks required for the affected packages before opening a pull request.

## Canvas development revision

Canvas is pinned to `dev-1.x#bf8d2180093bacc8c851c1abcc7c1a5122cb5dc7` with Canvas Translate 1.0.0-beta1 and Custom Elements 3.5.0. Upgrade this set together with Headless 0.13.1, Headless Next 0.10.1, Headless React 0.7.1 and their locked patches. Composer records the exact source revision. Development revisions do not receive Drupal release security coverage; move back to a compatible tagged release when available.

Unlike release archives, this development checkout does not include compiled editor assets. Composer's post-install and post-update hooks run `scripts/build-canvas.sh`, using the upstream npm lockfile to build both the editor and the embedded preview. Node 24.5+ (or 22.23.4–22.x), npm, and network access are required on the build machine. DDEV's Node 24 runtime is suitable. To rebuild manually, remove the generated `docroot/modules/contrib/canvas/ui/dist` directory and run `ddev exec bash scripts/build-canvas.sh`.

The starter recipe installs the native `site` page template (`canvas.page_variant.site`) on its Canvas pages. Its `site-shell` component provides four shared slots around the page-content marker. The frontend supplies the application header and footer, and renders the shared template once around the route outlet. Canvas pages render their main-content slot, including draft edits. Commerce and other application-owned routes use the empty `/site-shell` Canvas page to obtain the shared template through the standard content API. No custom regions endpoint or React region-marker patch is required.

Articles use the enabled `canvas.content_template.node.article.full` content template automatically. Its Article and Rich text components bind to the node's existing title, summary, creation date, image, and processed body fields. The template selects the same `site` page template. Edit and publish the content template in Canvas to change all article full views together; article lists and cards keep their existing GraphQL rendering. The template exposes the Article component's **Additional content** slot, so each article can add its own components after the body in the Canvas editor, stored in the `canvas_slot_additional_content` field. Its translations share the slot's components and translate their text, unless an editor gives a translation its own layout with **Customize layout…** in the Canvas language menu; create the translation in Drupal first. The recipe includes a French article translation and revalidation configuration for content-template changes.

Before upgrading an existing installation, back up the database, files and exported configuration. Deploy the matching frontend lockfile and Drupal dependencies together. Reinstall Canvas from clean sources if Composer reports local changes from previously applied patches. Run the following from the Drupal app. The View Unpublished upgrade requires rebuilding access records.

```bash
ddev drush updatedb -y
ddev drush php:eval 'node_access_rebuild();'
ddev drush cr
```

The recipe is the fresh-install source of truth; use `ddev install` to reset a disposable local site and verify it from scratch. That command replaces the database and generates new credentials, which must be copied into `apps/web/.env.local`.

DDEV installation and Acquia bootstrap refresh the primary Canvas Library after applying the selected recipes. On a single-frontend site, run `ddev drush php:script scripts/canvas-components` after importing code component configuration. This replaces the first frontend's component list with the sorted intersection of enabled external code components and enabled Library entries. Empty results abort without saving. Runtime URL overrides, page templates and content templates remain untouched. Review component ownership before using this on a multi-frontend site.

Database updates preserve the site's existing editorial configuration. Merge the following changes through your normal configuration deployment before activating the new sitemap and component definitions.

- Enable `cms_pages`, `cms_navigation`, `metatag` and `metatag_open_graph`. Include global, node, Article and Canvas page Metatag defaults. Review the base recipe's `graphql_compose.settings` changes and enable connections for Canvas pages, Articles and landing pages. Clear Drupal caches after changing the schema.
- Sync the external component definitions. For per-article composition, add the translatable `canvas_slot_additional_content` field from the recipe, enable it in GraphQL Compose for signed revision and unsaved form previews, and expose the Article component's `additionalContent` slot through the full Article content template. Keep the component UUID from your own template. Publish the updated template after reviewing translations.
- Run `ddev drush php:script scripts/cache-tags` after configuring the Article frontend. This adds missing revalidation targets for custom menu links, Metatag defaults and installed Image, Video and Document media bundles. Existing target settings are preserved. If you maintain your own targets, enable entity and list tags for media and send the additional `menu` tag on menu link changes.

The base recipe installs local Video and Document media types alongside Image. Each Article can now contain its own components below the body. A translation shares the original structure until an editor forks the layout. Resetting a fork can discard translation-only components. Review the translation before resetting.

Canvas patches support headless patterns, translation forks on pages and templated content, localized preview aliases, translated seed content, empty drop zones, emptied required inputs and optional numbers. Response metadata preserves empty JSON objects. The Next adapter handles monorepo registry paths, and the React server entry keeps the component registry on the server. Workbench preserves Drupal field names. The GraphQL 4.14 patches handle missing translations and prevent incomplete schemas entering the persistent cache.

The headless template is explicitly selected on Canvas pages, rather than made Drupal’s site-wide default. This keeps Drupal-owned login and administrative routes renderable without a JavaScript frontend.
