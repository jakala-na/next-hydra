# Drupal base recipe

This recipe provisions the Drupal content contract used by `@repo/cms-drupal`:

- routeable `landing_page` and `article` node types;
- `hero` and `featured_articles` Paragraph bundles;
- Image, local Video and Document media types;
- CKEditor 5 with Drupal's Basic HTML toolbar for Article bodies;
- GraphQL Compose routes, native menus, revision preview, and [automatic persisted queries](../../README.md#automatic-persisted-queries) for published content;
- regional languages and content translation for Drupal and Canvas;
- Metatag fields and defaults for search engines and sharing;
- GraphQL lists of Canvas pages, articles and landing pages for the sitemap;
- Canvas Translate for Canvas pages and content templates;
- an optional Additional content slot below the shared Article template body;
- preinstalled Hero, Featured Articles, Latest Articles, Article Card, Article, Rich Text, Site Shell, Announcement, and Text external Canvas component definitions;
- a Next.js for Drupal site that renders landing pages in the View-tab iframe;
- cache-tag revalidation for pages and their referenced article dependencies;
- viewer and previewer roles for OAuth clients;
- a public PKCE OAuth client (`client_id=cli`) for Canvas CLI and Workbench browser login; and
- a resource center, articles, and nested native navigation. The Editorial and Commerce recipes add the translated Paragraph and Canvas homepages and their Home menu link; Commerce includes products alongside the articles.

Next.js for Drupal sends saved View-tab revisions through its short-lived signed Draft Mode URL. The connector validates that URL with Drupal and loads the requested revision through GraphQL. GraphQL Compose Preview separately sends unsaved form previews with their UUID and token; the connector validates that pair through the GraphQL `preview` query. Both flows use `/api/drupal-preview` before redirecting the iframe to the page's canonical path.

The recipe defaults browser previews to `https://web.next-hydra.localhost`. For a hosted or non-Portless frontend, update the site under `/admin/config/services/next` and preserve the `[node:preview:uuid]`, `[node:preview:token]`, and `langcode=[node:langcode]` placeholders in `GRAPHQL_COMPOSE_PREVIEW_URL`.

## Languages and translations

The recipe uses Drupal's standard catalogue IDs (`en`, `en-gb`, `es`, `fr`, `de`, `it`, `pt-pt`, and `nl`) while retaining the frontend's regional URL prefixes (`/en-GB`, `/es-ES`, `/fr-FR`, and so on). Landing pages, Articles, Paragraph text, menu links, Image Media, and Canvas pages are translation-enabled. Structural references such as the hero image remain shared across translations.

Canvas Translate adds a translation workspace at `/canvas/app/canvas_translate`. It translates Canvas page component values as content translations and stores translated content-template values as language-specific configuration overrides. The module is currently a beta dependency, so review its release status before a production upgrade. Administrators can access the workspace; grant its restricted `translate canvas content` permission deliberately when creating a dedicated translator role.

Page translations share structure by default while retaining their translated component values. Editors can fork a translation to change its layout independently. The full Article template also exposes Additional content, a translatable component tree below the body. A forked Article translation can add or remove components in this slot independently.

The CMS Pages module makes Canvas page listings available in GraphQL. Its `setTranslations` recipe action writes language overrides for shared template configuration. The CMS Navigation module supports optional language-to-menu mappings in the `cms_navigation.locales` third-party setting on the main and footer menus. Enable mapped menus in GraphQL Compose. The original menu is used when no accessible mapping exists.

The recipe preinstalls the external Canvas component definitions used by the Editorial and Commerce Canvas homepages and their corresponding derived `canvas.component.js.*` records. Recipe config synchronization suppresses Canvas component discovery, so both layers are included explicitly and a clean install does not require an initial component push. Run the package's `canvas:push` command after changing local component metadata to update Drupal. The Canvas parametrized-width image style is included explicitly so components with image entity-reference props can calculate their dependencies during the same clean recipe installation.

The Canvas demo homepage mirrors the regular homepage's Hero and Featured Articles blocks. Featured Articles composes Article Card children through its `articles` slot, and each card selects an Article content entity.

The frontend sends the requested Drupal langcode explicitly for GraphQL routes, menus, and previews. Canvas requests use Drupal's localized path. A translation therefore cannot reuse another locale's cached route or menu result.

The recipe configures local revalidation through `http://host.docker.internal:3001/api/revalidate` and leaves the secret empty. `ddev install` generates a secret, stores it on the Drupal site, and prints the matching `REVALIDATION_SECRET` for `apps/web/.env.local`. During local development, run the Drupal package's `dev:web` command so Portless uses port 3001 and Next.js listens on the host for DDEV.

For a complete site, apply the selected homepage recipe to a fresh Drupal installation from the web root:

```sh
# CMS-only site
drush recipe ../recipes/next-hydra-editorial -v

# Or, a Commerce site
drush recipe ../recipes/next-hydra-commerce -v
```

Both homepage recipes include this shared base recipe. Editorial imports homepages with a hero and featured articles. Commerce imports the same homepages with a product collection between those blocks, in both Paragraphs and Canvas; it does not create separate catalog sample pages. The collection omits the category ID to request an unfiltered collection. Apply only one homepage recipe: importing another recipe does not replace existing content with the same UUID.

The regular homepage, Canvas homepage, and `/resources` page reference the same three demo Articles. Their Featured Articles blocks expose every referenced `node:{id}` dependency through Drupal cacheability. Editing one Article therefore refreshes its Article route and each cached page that embeds it, without invalidating unrelated pages. Canvas page changes likewise invalidate the matching `canvas_page:{id}` frontend cache entry.

## Updating the content model

Create fields and bundles through Drupal or Drush, export their configuration, and add only the dependency-closed configuration to this recipe. After applying the recipe to a clean site, regenerate the connector schema:

```sh
pnpm --filter @repo/cms-drupal generate
```

Drupal 11.4 can export a Commerce homepage, including referenced media and files, with:

```sh
php core/scripts/drupal content:export node <node-id> \
  --with-dependencies \
  --dir=../recipes/next-hydra-commerce/content
```

Use `next-hydra-editorial/content` for CMS-only homepages. Keep shared articles, media, files, and the resource-center page in `next-hydra-base/content`; remove their duplicate exports from the homepage recipe. Never put a homepage or its Home menu link back into the base recipe, since that would make Drupal skip the selected homepage variant.

Core's exporter does not currently emit portable embedded values for `entity_reference_revisions` fields. Keep Paragraphs embedded under the parent node's `field_components` values, as the demo landing pages do, rather than committing exported numeric Paragraph IDs.

## Native page template

The `site` page variant is shared by the Canvas pages and owns the `preHeader`, `postHeader`, `preFooter`, and `postFooter` slots around a native page-content marker. The frontend's `site-shell` component combines these slots with the application header and footer. The published empty `/site-shell` Canvas page lets frontend-owned routes fetch the same shared template through the standard Headless content API. The matching Workbench fixture is in `packages/cms-drupal/page-templates/site.json`. The recipe seeds the template once; routine component pushes exclude page templates to preserve subsequent editorial changes and translations.

The recipe configures Next revalidation for `page_variant` entities. The old theme PageRegion configuration and custom region endpoint are no longer used.

The headless template is explicitly selected on Canvas pages, rather than made Drupal’s site-wide default. This keeps Drupal-owned login and administrative routes renderable without a JavaScript frontend.

The Site template seeds one Announcement component above the header, identifying the Next Hydra template demo and linking to `https://next-hydra.dev`. Other shared slots start empty. Edit the component fields in Canvas to change the message and destination.
