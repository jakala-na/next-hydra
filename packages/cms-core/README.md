# Shared CMS content

The authoring files are provider-neutral. Contentstack and Drupal own their native schema, asset, entry, navigation and publication writes. Import uses Migrate SDK with file-backed, destination-scoped tracking. CLI authoring and planning need no CMS credentials.

From an installed workspace, discover the selected provider's command options:

    pnpm --filter cli cli cms data --help
    pnpm --filter cli cli cms data model --output content-model.json
    pnpm --filter cli cli cms data init --directory ./content --model content-model.json
    pnpm --filter cli cli cms data schema --model ./content/content-model.json --output content.schema.json
    pnpm --filter cli cli cms data validate --directory ./content
    pnpm --filter cli cli cms data setup --directory ./content --state-directory ./.migrate --plan

The exported schema describes an object with model, assets, entries, navigation and announcements properties. Store those respective values as content-model.json, assets.json, entries.json, navigation.json and announcements.json in the folder. All five files are required; unused collections are empty arrays. The schema is derived from Effect and its entry/block alternatives follow the selected model.

The initial portable model supports page and article entries, hero/rich-text blocks and, when commerce is installed, product-collection blocks. It declares the profile key, default locale and enabled locales. These are installed authoring types, not an arbitrary CMS schema language; additional types need provider mappings and frontend rendering. Native provider fields outside this contract remain provider-owned.

Each logical entry has a stable key and one record per locale. Every translation needs its default-locale record. Routes are relative application paths; locale prefixes belong to routing, not the path field. Links use either an entryKey or a URL. Rich text uses paragraph/heading blocks with text spans and bold/italic marks. Heading level is 2, 3 or 4. A hero has at most two links, matching the current Drupal hero. Images use asset keys; assets supply a file path relative to the profile folder or an HTTP(S) URL and alt text for each used locale. Local asset byte changes participate in the import revision; change a remote source URL to explicitly import changed remote bytes.

Validation traverses all files and checks types, unique keys/routes, translations, assets and content links. Planning does the same traversal, lists stages and reports commerce category keys without reading or writing destination resources. CMS planning does not claim that external commerce IDs already exist.

For commerce blocks, export actual category identifiers after catalog import:

    pnpm --filter cli cli commerce data references --catalog ./catalog/catalog.json --output commerce-references.json

Pass the resulting categories mapping to CMS setup with --commerce-references commerce-references.json. Source content uses categoryKey; the provider writes the actual Commerce category ID.

For Drupal, first complete normal cms provision, then run:

    pnpm --filter cli cli cms data setup --directory ./content --state-directory ./.migrate --app-directory ../drupal

The app directory is relative to the CLI process (normally apps/cli). The default transport is ddev. On a bootstrapped Drupal host, --transport drush uses its local Drush executable instead. Provisioning runs through Drupal's entity APIs in that host context; frontend viewer credentials are not used to write content. Canvas components and native article/navigation setup must already be installed by the selected recipes. Entry publication is a separate stage. The main navigation input replaces that site's declared main menu.

For Contentstack, first complete normal cms provision and configure its alias:

    pnpm --filter cli cli cms data setup --directory ./content --state-directory ./.migrate --management-token-alias my-stack --branch main --contentstack-environment development

The model stage adds portable native fields and the article/rich-text definitions while preserving other installed fields. Assets/entries use the Management Token alias. Publication targets only the named environment. Entry identity is scoped to the stack and branch; it is shared across publish environments. Existing starter entries are adopted by route (and the singleton main navigation), then receive source keys. Runtime delivery/preview tokens remain separate.

Keep the same profile key, target and state directory when updating or retrying. The importer upserts declared entries. Omitted pages/articles are retained; removing source records is not an implicit deletion request. Ordinary CLI/API errors describe failures, and the Migrate state records completed work. Verify published routes, translated navigation and draft preview in the actual frontend after import. A plan alone proves only local source validity.
