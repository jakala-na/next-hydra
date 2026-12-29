# Shared CMS content

The authoring files are provider-neutral. Provider provisioning owns native types, fields, blocks and locales. Contentful and Payload run the Migrate SDK import during provisioning. For a site with the model already installed, use `cms data setup` directly. Keep the file-backed state for each destination private and available to subsequent imports. CLI authoring and planning need no CMS credentials.

From an installed workspace, discover the selected provider's command options:

    pnpm --filter cli cli cms data --help
    pnpm --filter cli cli cms data model --output content-model.json
    pnpm --filter cli cli cms data init --directory ./content --model content-model.json
    pnpm --filter cli cli cms data schema --model ./content/content-model.json --output content.schema.json
    pnpm --filter cli cli cms data validate --directory ./content
    pnpm --filter cli cli cms data setup --directory ./content --state-directory ./.migrate --plan

The exported schema describes an object with model, assets, entries, navigation and announcements properties. Store those respective values as content-model.json, assets.json, entries.json, navigation.json and announcements.json in the folder. All five files are required; unused collections are empty arrays. The schema is derived from Effect and its entry/block alternatives follow the selected model.

Store a decoded site-relative path on each entry. Use `/` for the root and `/guides/été` for a nested page. The [page path schema](routing.ts) rejects empty and dot segments, trailing slashes on non-root paths, query strings, fragments, encoded input and reserved first segments such as `api` and the site's locale codes. Give every page and article a distinct path within its locale. Links to external URLs and anchors have their own rules.

Contentful and Payload recipes install a complete `starter/` directory in the provider package. `cms provision` and `cms data setup` both read it through the same loader and Migrate SDK definitions used for `--directory`. Run `cms data setup --plan` to inspect that import offline. Use `cms data init --directory ./content` to copy the source into an editable directory, including referenced local media. Keep the same state directory when switching from the starter to an edited copy.

Provisioning, setup and export select starter records in the installed locales. Use `cms data init --model` to export a subset. If the starter has no translation for an installed locale, it copies its default text into that locale, including navigation, announcements and image alt text. Translate this copy before publishing a real site. Custom directories are validated as written. Contentful imports the default locale. Payload imports the locales in the selected profile. The editorial homepage pairs the hero with featured articles. The commerce homepage adds a product grid between them. Drupal and Contentstack provision their own native recipes.

The initial portable model supports page and article entries, hero and rich-text blocks, featured-articles and latest-articles blocks when declared by the provider, and product-collection blocks when commerce is installed. It declares the profile key, default locale and enabled locales. These are installed authoring types, not an arbitrary CMS schema language; additional types need provider mappings and frontend rendering. Native provider fields outside this contract remain provider-owned.

Payload supports optional article publication dates. Contentful assigns publication dates itself and rejects authored `publishedAt` values. Both import descriptions on child navigation links. Each logical entry has a stable key and one record per locale. Every translation needs its default-locale record. Routes are relative application paths; locale prefixes belong to routing, not the path field. Links use either an entryKey or a URL. Rich text uses paragraph/heading blocks with text spans and bold/italic marks. Heading level is 2, 3 or 4. A hero has at most two links, matching the current Drupal hero. Images use asset keys; assets supply a file path relative to the profile folder or an HTTP(S) URL and alt text for each used locale. Local asset byte changes participate in the import revision; change a remote source URL to explicitly import changed remote bytes.

Each `navigation.json` record has key `main` and a locale. `items` supplies the header menu. Use `brandName` for the name shown in the header and footer, `footerDescription` for optional footer copy, and `footerItems` for footer links. Both menus support one level of child links. An empty `footerItems` array clears that menu. Use an empty `footerDescription` to clear the copy. Omitting the new fields keeps existing content.

Validation traverses all files and checks types, unique keys/routes, translations, assets and content links. Planning does the same traversal, lists migrations and reports commerce category keys without reading or writing destination resources. CMS planning does not claim that external commerce IDs already exist.

## Import order and references

The Migrate SDK registry uses dependencies to determine import order. You can put pages before their articles in `entries.json`. A featured list uses article IDs for the same locale and preserves the order of `articleKeys`.

Drupal and Contentstack import assets, write articles, apply article publication settings, write pages, then apply page publication settings. Navigation and announcements wait for those steps.

Payload groups translations by entry key. They share a path, article image and publication date. On first import, Pages, Media and Site Settings must be empty. Preserve the destination marker and journal for subsequent updates. See [Payload content updates](../cms-payload/README.md#starter-content-and-updates) for cache and Search behavior. The optional Brands installation manages its own tenant content.

Contentful saves and conditionally publishes each item in one migration. Contentful assigns entry and asset IDs. Migrate SDK tracks them by source key and locale. A forward or circular page reference can create a draft stub that the page migration later fills in. A selected commerce category uses the ID tracked by the commerce migration. Use `cms data setup --draft-only` to skip publication. Rerun without the flag to publish.

## Commerce categories

CMS provisioning does not import products. A product collection can omit `categoryKey` for an unfiltered listing. Drupal, Contentful and Payload can also bind a collection to the selected commerce provider’s existing category migration. Contentstack leaves its JSON category field available for an installed editor picker. MigrationReferenceLookup resolves native identities from the declared definitions.

For a filtered Drupal, Contentful or Payload collection, put `categoryKey` in the CMS source and supply the original commerce source profile and Migrate state root:

    pnpm --filter cli cli cms data setup --directory ./content --commerce-directory ./catalog --state-directory /path/to/project-migrate-state

The command composes the selected provider's existing category definition and its dependencies with the CMS definitions. The composed run uses the original commerce project store and source identities. CMS definition IDs include the CMS destination identity, so multiple sites or stacks remain separate within that store. Reuse the same state root used by commerce data setup. Supply --bindings when its commerce binding file is not bindings.json inside the commerce profile. Configure the same private commerce/auth environment used by that import. Source planning validates category keys from the actual commerce profile without credentials or destination calls. There is no separate native-ID export or mapping file.

For Drupal, first complete normal cms provision, then run:

    pnpm --filter cli cli cms data setup --directory ./content --state-directory ./.migrate --app-directory ../drupal

The app directory is relative to the CLI process (normally apps/cli). The default transport is ddev. On a bootstrapped Drupal host, --transport drush uses its local Drush executable instead. The selected recipes must supply the Canvas components, article fields, languages and `cms_navigation` module. For an older site, enable `cms_navigation` through Drush during site setup. Entry publication is a separate stage. Imported header and footer links use separate native menus per locale. The CMS navigation module resolves both GraphQL menus and falls back to starter menus for languages without imported navigation. The brand and footer copy use the native site name and slogan. Each locale can have its own links, order and empty menu.

For Contentstack, first complete normal cms provision and configure its alias:

    pnpm --filter cli cli cms data setup --directory ./content --state-directory ./.migrate --management-token-alias my-stack --branch main --contentstack-environment development

The stack needs the selected content types and blocks, including the recipe's source key fields, and the profile's locales before import. Assets and entries use the Management Token alias. Publication targets the named environment. Entry identity is scoped to the stack and branch and shared across publish environments. The importer adopts starter entries by route and the existing navigation by its singleton identity, then assigns source keys. Run `cms migrate` before importing branded navigation into a stack created before the brand and footer fields were added. Delivery and preview use their own runtime tokens.

Keep the same profile key, target and state directory when updating or retrying. The importer upserts declared entries. Omitted pages/articles are retained; removing source records is not an implicit deletion request. Ordinary CLI/API errors describe failures, and the Migrate state records completed work. Verify published routes, translated navigation and draft preview in the actual frontend after import. A plan alone proves only local source validity.

## CMS route rendering

The shared `/[locale]/[[...url]]` page sets `unstable_paramMatching = { url: "blocking" }` for every provider. The default-locale homepage prerenders. On a cache miss, other CMS paths wait for their own render. This avoids replaying expired content from a shared catch-all fallback while keeping Cache Components and partial prefetching enabled. Providers still invalidate their own dependency tags.

When upgrading Next.js, recheck this experimental option in a production build. After publishing, verify the first response for the homepage and an article, check shared navigation, and confirm that unrelated content stays cached.

## Published reference invalidation

Every frontend uses the `cms` profile in `packages/next-config/index.ts` for published CMS reads. Keep `CMS_CACHE_MODE=timed` (15-minute revalidation) until a publish reaches the frontend and you see the change. Successful callbacks invalidate tags immediately in both modes. To reduce background reads, set `CMS_CACHE_MODE=webhook` (24-hour revalidation) on the verified frontend and redeploy. Publish again and check the response for `"cacheMode": "webhook"`. Restore `timed` and redeploy if delivery stops.

Payload invalidates tagged Local API reads in the Web process. For a CLI import into a running Payload site, pass `--revalidate` to `cms data setup`.

Drupal sends authenticated tags to `/api/revalidate` and can specify shorter lifetimes. For direct Contentful or Contentstack invalidation, send authenticated webhooks to each frontend’s `/api/cms/invalidate` route. Contentful projects provision webhooks with the CMS CLI. Contentstack projects manage stack webhooks from App Config. See the installed CMS provider’s README for setup.

### How tags reach a page

For Contentful and Contentstack, the receiver calls `revalidatePath` for each valid page path in every configured locale. [Internal paths](../i18n/routing.ts) use next-intl’s `routing.locales` for the `[locale]` segment. For example, if a domain or a custom `/en` prefix selects `en-US`, the destination for `/guide` is `/en-US/guide` and the root is `/en-US`. A webhook with an English CMS locale code also refreshes `/fr-FR/guide` when French is configured, covering a previously missing translation that can now use fallback content.

The page itself carries `entry:<id>`, so renames and removals also expire the old cached result even if the payload omits the previous path. Shared `entry:<id>` and `asset:<id>` tags cover references across locales. Use `cms` for manual recovery of all published reads.

Select the ID of each expanded entry and asset in the GraphQL query. Collect tags before mapping results to view props. For example, if a page loads Tabs → Section → Article, its cached result carries the IDs of Tabs, Section and any resolved Article. Changing the Article invalidates its tag on every page that used it.

When a referenced Article is missing from GraphQL, the page still has the Section tag. On publication the webhook receiver asks the Delivery API for the Article’s direct parents and invalidates their tags. If Section itself was missing, publishing it invalidates Tabs the same way. This depends on the delivery service exposing the parent link and the query selecting the parent’s ID.

Keep project-specific membership rules in `queryChanges` in the installed provider’s `routes/invalidate.ts`. A filtered collection such as “latest three articles” needs a membership tag on the query, even when empty. Emit the same tag for relevant publication events. Custom JSON references, cross-space links and external search results may need their own rules.

### Recovery and timing

Each webhook expires tags with `revalidateTag(tag, { expire: 0 })`. The next read repopulates the cache. A missed delivery or a stale Delivery API response can leave old content cached until the fallback refresh. If a change is missing, check the delivery log, verify the published response and retry the event or use the authenticated `/api/revalidate` endpoint. See the provider README for the recovery command.
