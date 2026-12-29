# Contentful provider

This provider uses the US Contentful endpoints. The starter importer and Live Preview setup use the default locale. The installed starter uses English copy in that locale. Contentful supplies article publication dates, so omit `publishedAt` in custom files. Published pages and search use the workspace locales. Both site variants include a homepage at `/`, a maintenance article, and header and footer menus. Selecting Algolia adds [content search](#algolia-search). Use the same default locale in Contentful and `packages/site-config/localization.ts`. Configure every workspace locale in Contentful before enabling it on the site.

## Starter content

Composition installs the selected JSON files in `packages/cms-contentful/starter`. Both `cms provision` and `cms data setup` read this directory by default. Pass `--directory` to either command to use your own files. Both paths use the same Migrate SDK definitions and tracking. See the [shared content format](../cms-core/README.md) for file structure and reference rules. Preview the installed starter offline with `pnpm --filter cli cli cms data setup --plan`.

| Project | Homepage blocks in display order |
| --- | --- |
| CMS only | Hero linking to the maintenance guide, featured articles |
| CMS with Shopify or commercetools | Hero linking to the maintenance guide, three products from the active catalog, featured articles |

Commerce projects include the product content type, renderer and GraphQL fields. The default grid needs no category import. For a custom profile, see [Customize the starter content](#customize-the-starter-content).

## Provision a site

Start with an empty Contentful space using the site's default locale, or an environment you already provisioned with this command. Run the examples from the project root. The CLI runs in `apps/cli`, so the examples use full paths.

### 1. Set up your own Contentful app

This app gives the CLI permission to create content types and import content. You only need to set it up once. No personal access token, hosted frontend or separate server is required.

1. Make a private folder outside the project. Use a different folder name for each project. Run these commands in the same terminal you'll use below.

   ```sh
   PRIVATE_DIR="$HOME/.config/contentful/my-site"
   mkdir -p -m 700 "$PRIVATE_DIR"
   echo "$PRIVATE_DIR"
   ```

2. In **Organization settings → Apps**, click **Create app**. Give it a name such as “Site setup” and save it. Copy the **App definition ID** from the app details. Leave the frontend and editor locations empty. [Contentful's backend app guide](https://www.contentful.com/developers/docs/extensibility/app-framework/app-identities-and-events/) shows the screens.
3. Open the app's **Security** tab and click **Generate key pair**. Move the downloaded private key into the folder printed above and name it `app.pem`. Keep it private. It can request access for every installation of this app.
4. Open your space, go to **Apps → Custom apps**, find your app and choose **Install**. Select the environment you want to provision, usually `master`, and authorize access. [Installation instructions](https://www.contentful.com/developers/docs/extensibility/app-framework/tutorial/#install-your-app-to-a-space)
5. Open **Settings → API keys** in that space. Create or select a [delivery and preview key pair](https://www.contentful.com/developers/docs/references/authentication/) with access to that environment. Copy the space ID, delivery token and preview token.

### 2. Save the CLI settings

Create `app.env` in the same private folder. Replace the example values below. Use the full folder path printed in step 1 for the key file. Keep both files outside Git and the web app.

```dotenv
CONTENTFUL_SPACE_ID=your-space-id
CONTENTFUL_ENVIRONMENT=master
CONTENTFUL_APP_DEFINITION_ID=your-app-definition-id
CONTENTFUL_APP_PRIVATE_KEY_FILE="/full/path/to/my-site/app.pem"
CONTENTFUL_DELIVERY_TOKEN=your-delivery-token
CONTENTFUL_PREVIEW_TOKEN=your-preview-token
```

```sh
chmod 600 "$PRIVATE_DIR/app.pem" "$PRIVATE_DIR/app.env"
```

### 3. Provision the site

```sh
pnpm --filter cli cli --env-file "$PRIVATE_DIR/app.env" cms provision \
  --state-directory "$PRIVATE_DIR/state" --output "$PWD/apps/web/.env.local"
```

Provisioning checks your settings, content profile and output destination first. After confirmation it generates a [ten-minute app token](https://www.contentful.com/developers/docs/extensibility/app-framework/app-identity/) in memory, applies the schema, imports the starter content and checks the homepage through the delivery and preview APIs. It then syncs the GraphQL schema and generates types for the installed components. If it expires during a run, repeat the command with the same state directory.

The local publisher creates a new file. If `apps/web/.env.local` already exists, use a fresh output path such as `"$PRIVATE_DIR/web.env"` and merge the runtime settings into the existing file. Set `NEXT_PUBLIC_WEB_URL` separately to your site origin. To reuse preview URLs across runs, set `CONTENTFUL_PREVIEW_SECRET` in `app.env` to a separate random value of at least 32 characters. Otherwise provisioning generates a fresh secret. Finish with [Live Preview](#live-preview).

### Use an existing app access token

If your organization provides an app access token for the target environment, skip the app setup. In your private `app.env` file, set `CONTENTFUL_SPACE_ID`, `CONTENTFUL_ENVIRONMENT` and `CONTENTFUL_APP_ACCESS_TOKEN` alongside the delivery and preview tokens. Omit `CONTENTFUL_APP_DEFINITION_ID` and `CONTENTFUL_APP_PRIVATE_KEY_FILE`. If the token expires, get a fresh one and rerun the command with the same state directory.

## Customize the starter content

The following commands work offline. Choose a fresh directory and follow the [shared profile guide](../cms-core/README.md). To use the edited profile on first import, pass the same `--directory` to `cms provision`.

```sh
pnpm --filter cli cli cms data model
pnpm --filter cli cli cms data init --directory "$PWD/content"
pnpm --filter cli cli cms data validate --directory "$PWD/content"
pnpm --filter cli cli cms data setup --directory "$PWD/content" --plan
```

Keep the original state directory for imports into this environment. Use `cms data setup` for changes to the source files and `cms migrate` for schema upgrades. An import can overwrite edits made directly in Contentful. Decide which system owns each entry before importing changes. An enabled announcement appears only when it has a message, link title and valid link URL. Use HTTP(S) URLs ending in jpg, jpeg, png, gif or webp for images. Local files use the separate Upload API, whose app access still needs live verification.

```sh
pnpm --filter cli cli --env-file "$PRIVATE_DIR/app.env" cms data setup \
  --directory "$PWD/content" --state-directory "$PRIVATE_DIR/state"
```

### Preview the import before publishing

`cms provision` saves and publishes starter content automatically. To inspect the drafts first, install the model with `cms migrate`, prepare your content directory, then run the following command.

```sh
pnpm --filter cli cli --env-file "$PRIVATE_DIR/app.env" cms data setup \
  --directory "$PWD/content" --state-directory "$PRIVATE_DIR/state" --draft-only
```

Inspect the drafts with the Preview API. To publish, run the same command without `--draft-only` using the same state directory and unchanged source. Entries marked `published: false` and their owned blocks and actions stay in draft.

Contentful assigns IDs to entries and assets. Each source item owns its writes. A page saves its CTAs, blocks and page entry, conditionally publishing each with the version returned by Contentful. Migrate SDK saves the returned IDs in the item's journal when the attempt finishes and writes one tracking record on success. A rejected publication can retry against the saved draft. If a create response is lost or the process terminates before saving the journal, inspect Contentful for an untracked draft before retrying. Keep the state directory with the project. Starting with an empty directory against existing content can create duplicates.

When a page links to a page that has no ID yet, the SDK creates a title-only draft through the target migration's stub handler. The CTA uses the returned ID immediately. The normal page import fills in that draft and applies its publication setting. This handles forward, reciprocal and self-links.

The SDK records failures per item. A failed draft or publication can leave other entries published, including entries that link to an unavailable target. The command reports a failed run. Fix the cause and retry with the same state directory to resume unfinished work.

## Links and collections

**Call to action** entries have a label, an internal reference to an Article or Landing page, and an optional external URL. The internal reference takes priority and follows changes to the page path. In a hero, select up to two actions in display order. An announcement links to one action. In a content profile, use `{"label":"Read guide","entryKey":"maintenance-guide"}` or `{"label":"Contact","url":"https://example.com/contact"}`. The importer creates the linked entries.

**Featured articles** displays one to three selected articles in order. In `entries.json` use a block such as `{"type":"featured-articles","key":"guides","title":"Equipment guides","articleKeys":["maintenance-guide"]}`. The articles must exist in the same locale. Published pages can only feature published articles.

**Dynamic product collection** is installed with Shopify or commercetools. The shared storefront grid uses the current buyer and locale. Set the limit to 3, 6 or 9. Leave the category empty to show products from across the catalog. The optional `productCategory` field takes a native commerce category or collection ID. Saving the entry refreshes the server grid in preview.

For imports, use a source key instead of a native ID, for example `{"type":"product-collection","key":"equipment","title":"Equipment","limit":6,"categoryKey":"equipment"}`. A source key requires the commerce data add-on. Use the directory and migration state from the matching catalog import. Check the source before provisioning.

```sh
pnpm --filter cli cli cms data setup --directory "$PWD/content" \
  --commerce-directory "$PWD/catalog" --plan

pnpm --filter cli cli --env-file "$PRIVATE_DIR/app.env" cms provision \
  --directory "$PWD/content" --commerce-directory "$PWD/catalog" \
  --state-directory "$PRIVATE_DIR/state" --output "$PWD/apps/web/.env.local"
```

Include the selected commerce provider settings in the CLI environment for category imports. Use `--bindings` if the catalog bindings file is outside the catalog directory. The default product grid requires no category import.

## Schema setup and optional upgrades

Provisioning applies the [editorial model](migrations/scripts/2026-12-18-120000-create-editorial-types.ts) and [path validations](migrations/scripts/2026-12-23-120000-validate-page-paths.ts) before importing content. New projects need no separate migration command.

For an existing space, run the plan below and review both `article.path` and `landingPage.path` before applying it. The migration keeps existing size limits and stops if it encounters a conflicting pattern. It adds [publish-time uniqueness](https://www.contentful.com/developers/changelog/unique-field-validation-upon-publishing-is-now-available/) to each type. Review already published entries for malformed paths and for an article and a landing page sharing the same path in a locale. Resolve conflicts before reindexing. The migration leaves existing entry values unchanged.

To review the model or apply your own later changes, use the same private app settings as provisioning. Migration commands need no runtime keys. Check the target shown by the plan before applying it.

```sh
pnpm --filter cli cli --env-file "$PRIVATE_DIR/app.env" cms migrate status
pnpm --filter cli cli --env-file "$PRIVATE_DIR/app.env" cms migrate plan
pnpm --filter cli cli --env-file "$PRIVATE_DIR/app.env" cms migrate
```

- `status` reads the environment's history and lists the current version and pending filenames without loading migration code.
- `plan` evaluates only pending scripts against an in-memory copy of the current schema. Each script sees the previous script's projected result. It previews field and type changes without sending writes, even on an empty space.
- `migrate` rebuilds and validates the plan, creates the administrative `schemaMigration` type if needed, then saves and activates changes in order. Provision runs this step before importing content. The migration command itself leaves editorial entries alone.

Each successful script gets an unpublished entry containing its timestamped key, SHA-256 checksum and application time. The last key is the current version. Keep applied files unchanged and add later scripts for corrections. A changed checksum, a gap in history or an out-of-order insertion stops the run.

### Author a migration

```sh
pnpm --filter cli cli cms migrate create add-article-seo-title
```

This offline command generates a TypeScript file under `packages/cms-contentful/migrations/scripts` with a UTC timestamp. Replace the placeholder with an `up` function using the [Contentful migration DSL](https://github.com/contentful/contentful-migration). Keep all changes inside the function and use only the DSL and supplied schema snapshot. Planning runs trusted local code. Keep scripts self-contained since the checksum covers the script file.

Use this runner for content types and fields. Before any writes, the planner rejects removal, omission or disabling of existing fields, loss of localization, changes to field or array item types, changes between asset and entry links, and narrower lists of allowed linked content types. These changes need a separate data migration. The planner uses the offline parser from the pinned `contentful-migration` package. Recheck its request format and preview tests before changing that dependency.

Run one migration process per environment. Activation and history updates are separate requests. Check for an existing compatible field before creating it so retries after a lost receipt are safe. If an update was saved but activation failed, inspect the pending type in Contentful, activate the intended change and rerun the plan. Keep content imports separate with `cms data setup`.

## Sync the GraphQL schema

After changing the content model in Contentful, run these commands from the workspace root.

```sh
pnpm --filter cli cli --env-file "$PWD/apps/web/.env.local" cms generate
pnpm --filter @repo/cms-contentful typecheck
```

Generation reads the selected environment using `CONTENTFUL_SPACE_ID`, `CONTENTFUL_DELIVERY_TOKEN` and optionally `CONTENTFUL_ENVIRONMENT` (defaults to `master`). It needs no management credentials. Commit `gql/schema.graphql` and `gql/graphql-env.d.ts` in this package. The generated `gql/graphql-cache.d.ts` stays local.

The typecheck includes `gql.tada check --fail-on-warn`. Query variables and results come from the documents and synced schema. Contentful exposes some values such as menus and rich text as opaque JSON, so the renderer checks those values at runtime.

## Component registry

The server resolves each block by its Contentful GraphQL `__typename`. The same registry serves landing page components and rich text embeds. Articles use a separate page adapter.

1. Export the fragment and its React component from the same file, as in [hero.tsx](components/blocks/hero.tsx). Select `__typename` and `sys { id }` with `@_unmask`. Use the same name for the fragment and its export, then infer the data with `ResultOf<typeof HeroBlock>`.
2. Name the component after the GraphQL type. Use `renderRichText(data.body)` for nested blocks and `livePreviewHelper?.getUIProps(...)` to map props to Contentful field IDs. The provisioning CLI imports the fragment, so load any server-only dependencies inside the component.
3. Add the component to `componentMap` and its named fragment to `componentFragments` in the [registry](components/component-registry.ts). Spread the fragment in [PageBlocks](components/block-fragments.ts) and pass it to `graphql()`. Both the page query and reference lookup use that selection. Allow the new type in the landing page and rich text field validations.

The registry stays on the server in draft mode. To preview unsaved changes to an adapter's own fields, wrap its presentation component in a client subscription like `PreviewHero`. Pass serializable fields and rendered children to the client. Keep server clients and adapter functions in the server component.

## Rich text embeds

Use **Embed** in a rich text body to insert a hero, rich text block, featured articles, image or, in a storefront, a dynamic product collection. Inline entries show an article or landing page title as a localized link. Use a hyperlink to choose your own label for a page, asset or URL.

The renderer follows up to four levels of embedded blocks. It skips circular references and missing embeds, and keeps the label of an unresolved hyperlink. Live Preview subscribes to the loaded entries and assets. Saving an inspected entry refreshes the server render so it can load newly linked entries and assets.

## Live Preview

```sh
pnpm --filter cli cli cms preview --frontend-origin https://www.example.com
```

In Contentful Settings → Preview, configure **Landing page** and **Article** with the printed template. Replace SECRET with the URL-encoded web preview secret and keep the entry and locale placeholders. Passing `--production-url` to provision also prints the template. Neither command changes the space's preview settings.

Open the homepage in Live Preview, select the hero heading and edit its title. A separate public session should still show the published heading. Visit `/api/disable-draft` to exit Draft Mode. Draft requests bypass the published cache.

## Delivery and invalidation

Published GraphQL reads send a persisted query hash by GET. A new hash can return HTTP 404 with `PersistedQueryNotFound`. The client then registers the query by POST. Large requests and unsupported GETs use POST. Delivery credentials stay in the authorization header. If you configure a shared CDN, keep cache keys isolated by space, environment, variables and authorization. Preview uses the preview token with an uncached POST and never registers a query.

Metadata and rendering share the same page read within one request. Published pages include linked blocks, rich text references and assets. Pages, announcements and sitemap data use the `hours` profile. Navigation uses `days`. Missing pages and responses with more than 128 tags or invalid tags bypass persistent caching.

### Published cache lifetime

Leave `CMS_CACHE_MODE` unset or set it to `timed` on the web deployment until you verify webhook delivery. The receiver expires matching tags immediately in both modes. The setting only controls the fallback for published pages, navigation, announcements and sitemaps.

| Web setting       | Background refresh after | Hard expiration |
| ----------------- | ------------------------ | --------------- |
| `timed` (default) | 15 minutes               | 24 hours        |
| `webhook`         | 24 hours                 | 7 days          |

The first request after the refresh interval can receive cached content while Next.js refreshes it. After hard expiration, the request waits for fresh content. The client can reuse a page for five minutes. These intervals do not schedule polling.

**Verify each frontend before extending its cache lifetime**

1. Configure webhooks as described below. Load a published page, edit its title and publish.
2. Check the delivery log for `POST /api/cms/invalidate`. Expect HTTP 200 and a positive `invalidated` count. Confirm the new title in a fresh page load.
3. To reduce background CMS reads, set `CMS_CACHE_MODE=webhook` on that frontend and redeploy. Publish again and confirm `"cacheMode": "webhook"` in the response.

If deliveries stop, restore `CMS_CACHE_MODE=timed` and redeploy. This setting does not monitor delivery health.

### Direct webhooks

Run `cms webhooks` in the composed CLI to configure every frontend in a space. By default, each gateway sends native Contentful events directly to `POST /api/cms/invalidate`. The command covers entry and asset publish, unpublish and delete across content types.

Create `gateways.json` in the private folder from the app setup (`$HOME/.config/contentful/my-site`). The project name and gateway IDs are stable identifiers. Use up to 24 lowercase letters, digits or underscores, starting with a letter. Use HTTPS origins without a path or trailing slash. Each row has one environment ID and one origin. Multiple frontends can share an environment.

```json
{
  "project": "store",
  "gateways": [
    {
      "id": "web",
      "environment": "master",
      "origin": "https://www.example.com"
    },
    {
      "id": "shop",
      "environment": "master",
      "origin": "https://shop.example.com"
    },
    {
      "id": "stage",
      "environment": "staging",
      "origin": "https://staging.example.com"
    },
    {
      "id": "dev",
      "environment": "development",
      "origin": "https://dev.example.com",
      "enabled": false
    }
  ]
}
```

Use the actual environment ID. [Alias subscriptions](https://www.contentful.com/developers/docs/extensibility/webhooks/overview/) have different delivery rules. Check mappings after a promotion. A gateway is active by default. Set `enabled` to false to disable all selected hooks on that gateway.

Each gateway defaults to `"webhooks": ["invalidate"]`. With [Algolia search](#algolia-search), add `"webhooks": ["invalidate", "search-index"]` to any gateway that should also index content. Use `["search-index"]` alone for an indexing-only destination. The CLI rejects empty, duplicate or unavailable selections before contacting Contentful.

Save `CONTENTFUL_SPACE_ID` and `CONTENTFUL_MANAGEMENT_TOKEN` in a private `hooks.env` file alongside `gateways.json`. Use a [user management token](https://www.contentful.com/developers/docs/references/authentication/) with access to webhook definitions, webhook signing settings and environment reads. The provisioning app token has insufficient scope. Keep the management token off the frontend and out of the JSON file.

Contentful uses [one webhook signing secret per space](https://www.contentful.com/developers/docs/extensibility/webhooks/secrets/). All environments and frontends in that space share it. Anyone with this key can sign requests for the whole space. Give it only to trusted server deployments.

1. Check **Settings → Webhooks → Settings**. If request verification is enabled, retrieve the original signing secret from your secret store. Contentful only shows the last four characters through the API. If you have lost the key, coordinate rotation with every webhook consumer before continuing.
2. For a space without signing, generate a key once with `openssl rand -hex 32`. Set `CONTENTFUL_WEBHOOK_SIGNING_SECRET` in the private `hooks.env` and on each receiving frontend to the same 64-character value. Keep the management token in the CLI file only.
3. Deploy the receivers, then preview and apply the plan below. Applying enables signing for **all** webhooks in the space before enabling new destinations. Run one provisioning job at a time per space. For upgrades, applying also removes the old secret header from managed hooks. Retire the old per-gateway secrets after verifying delivery.

From the workspace root, use absolute paths because the CLI starts in `apps/cli`.

```sh
pnpm --filter cli cli \
  --env-file "$HOME/.config/contentful/my-site/hooks.env" cms webhooks \
  --config "$HOME/.config/contentful/my-site/gateways.json"
pnpm --filter cli cli \
  --env-file "$HOME/.config/contentful/my-site/hooks.env" cms webhooks \
  --config "$HOME/.config/contentful/my-site/gateways.json" --apply
```

The first command previews changes. The second creates or updates managed webhooks. The CLI rechecks signing before creation. It retains an existing key and stops if the visible suffix differs. A matching suffix alone cannot validate the full key. Verify a real publish on each frontend. The name and `x-cms-gateway` marker must both match `cms.<project>.<id>` for invalidation or `cms.<project>.<id>.search-index` for indexing. A conflicting name stops the plan. Omitted hooks keep their current state by default. To remove omitted hooks or gateways, preview with `--prune` and use `--prune --apply` after reviewing the plan. An empty gateway list with both flags removes all managed hooks for this project. Other hooks remain untouched. Use `--refresh --apply` to rewrite managed definitions. Neither refresh nor pruning rotates or deletes the space key. Writes run sequentially. After a partial failure, run the preview again.

Both receivers use [Contentful request verification](https://www.contentful.com/developers/docs/extensibility/webhooks/request-verification/) on the POST path, original body and signed headers, including the event topic and timestamp. Keep the path, body and headers intact through proxies. Both check the space and environment before processing an event. HTTP 401 indicates a missing or invalid signature, a clock difference beyond the accepted window, or an identical delivery already processed on this instance. Keep clocks synchronized. Requests must be less than 60 seconds old and at most five seconds ahead.

Each running instance remembers in-flight and successful signatures until expiry. A failed lookup permits a retry. Separate instances and cold starts share only the timestamp check, so a duplicate within the window can invalidate the same tags again. No shared database is required.

For articles and landing pages, the receiver revalidates each distinct `fields.path` value in every site locale, including fallback locales. On publication the invalidation receiver queries the Delivery API for direct parents with `links_to_entry` or `links_to_asset` and invalidates those tags along with the changed ID. Removal events invalidate previously tagged IDs. Missed deliveries rely on the configured cache expiration or manual invalidation.

Select `sys { id }` on each expanded entry and `__typename` with `sys { id }` on assets. If GraphQL returns a partial page with `UNRESOLVABLE_LINK`, the published parent’s ID lets the receiver invalidate the page when the missing target is published. See [how tags reach a page](../cms-core/README.md#how-tags-reach-a-page).

For manual recovery, send `{"tags":["cms"]}` to `POST /api/revalidate` with `Authorization: Bearer <REVALIDATION_SECRET>`. Check [delivery freshness](https://www.contentful.com/help/faq/webhooks/) if a cached GraphQL result still shows the previous revision.

## Algolia search

Selecting Algolia installs `POST /api/cms/search-index` in web. Publish an article or landing page to index its current published fields. Linked fields refresh when the parent is indexed. Unpublishing an entry removes its own result. An optional article image is resolved through GraphQL. To customize selection and mapping, edit `packages/cms-contentful/search/mappings.ts` and reindex the affected type.

The mapper defaults to 10,000 bytes per localized JSON record. To override it, set `ALGOLIA_MAX_RECORD_BYTES` to the same whole number of bytes on web and in the CLI. Values from 1 through 100,000 are accepted. Check [Algolia's record limits](https://support.algolia.com/hc/en-us/articles/4406981897617-Is-there-a-size-limit-for-my-index-records) before raising the budget. Paid plans can allow larger records while still limiting the average to 10 KB. The mapper checks each record individually.

The mapper reserves room for required fields, then fits the summary, image description and body text in that order. A dry run reports an error if the required fields alone exceed the limit. Run `search reindex` after changing the budget to update existing records.

### Multilingual search

Set `locales` in `packages/site-config/localization.ts` to the Contentful locale codes the site serves, such as `["en-US", "fr-FR"]`. Keep page paths relative to the application. The site adds the locale prefix when it builds links. Use one Content index per environment. Each published translation has its own record and search filters results by the visitor's locale.

Store the exact CMS path the web route looks up, for example `/guides/été`. Use decoded text and omit trailing slashes on non-root paths. The first segment cannot be `api` or a locale configured for the site. For a French record, store `/guides/été` and let the frontend build `/fr-FR/guides/été`. Store the homepage at `/`. Other paths such as `/home` remain ordinary pages. If a link would resolve to a different path, indexing rejects the batch. Run `search reindex --entry <entry-id> --dry-run` to identify the affected locale.

A single webhook covers all languages. Publishing an entry refreshes its published translations together. A French page can inherit a changed English summary while keeping its published French title and path. Unpublishing French removes its record and keeps the English result. If one read fails, the receiver requests a retry before submitting any changes for that entry.

An unpublish event can lack locale status. If some locales still show an older publication and others are missing, the receiver returns HTTP 503 during the first ten seconds to allow Delivery to catch up. On a later retry it removes only the missing translations. Use `search reindex --entry <entry-id>` if a withdrawal is still missing after retries.

For independent translation releases, enable [locale-based publishing](https://www.contentful.com/help/localization/locale-based-publishing/) in Contentful. Web and search send `X-Contentful-Locale-Based-Publishing: true` on published GraphQL reads. This keeps unpublished locales hidden while allowing configured field fallback within a published translation. With entry-level publishing, Contentful can serve fallback values for every configured locale. See [GraphQL locale handling](https://www.contentful.com/developers/docs/references/graphql/locale-handling/).

### Deploy and register the webhook

Run `pnpm --filter cli cli search provision --output search.env` with your Algolia management credentials. Use a distinct `--index-prefix` for each deployment sharing an Algolia application. From the private output, set the search runtime credentials and `ALGOLIA_CONTENT_INDEX_NAME` and `ALGOLIA_CONTENT_WRITE_API_KEY` on web. The writer needs only upsert and delete access to the Content index. Keep the output private.

Add `search-index` to the selected [gateways](#direct-webhooks) and run the shared plan once for the space. Search subscribes to `Entry.publish` and `Entry.unpublish`. The receiver selects searchable types and handles unpublishing even when the payload omits fields. Verify a signed article publish returns HTTP 200 and produces the expected Content record. Unmapped publications return HTTP 204. Each indexing frontend writes to its configured Content index. Choose one writer per environment and index.

### Backfill or repair search

Load `CONTENTFUL_SPACE_ID`, `CONTENTFUL_ENVIRONMENT`, `CONTENTFUL_DELIVERY_TOKEN`, `ALGOLIA_APPLICATION_ID`, `ALGOLIA_CONTENT_INDEX_NAME` and `ALGOLIA_CONTENT_WRITE_API_KEY` in the CLI environment or a private file passed with `--env-file` before `search`. Use the same values as web.

```sh
pnpm --filter cli cli search reindex --dry-run
pnpm --filter cli cli search reindex
pnpm --filter cli cli search reindex --type article
pnpm --filter cli cli search reindex --type landingPage
pnpm --filter cli cli search reindex --entry <entry-id>
pnpm --filter cli cli search reindex --type article --locale fr-FR
pnpm --filter cli cli search reindex --entry <entry-id> --locale en-US --locale fr-FR
```

By default, reindex scans all workspace locales. Repeat `--locale` to select a subset using locale codes configured on your site. Dry runs fetch and map published content without Algolia writes. Bulk scans update published records in batches and leave missing IDs alone. To repair a missed removal, use `--entry` to delete missing records only for the selected locales. These commands never publish or change Contentful entries.
