# Initial catalogs

These provider-owned Migrate SDK definitions read the shared domain JSON from `commerce-core/catalog/` and import two independent starter datasets into Shopify. Commercetools reads the same source files through its own mapping. Select a group explicitly:

| Group | Products | Variants | Collection |
| --- | --- | --- | --- |
| `b2b` | Compact excavator, mobile lift, pallet truck, replacement attachment | 6 | `equipment-catalog` |
| `b2c` | Trail jacket, hiking shirt, daypack, insulated bottle | 10 | `outdoor-catalog` |

Both datasets include a discounted price and a sold-out variant. They exercise native variant options, typed product attributes, a variant override and related-product references. They contain English/French content, categories, stock and AI-generated studio photos matched to the product's model or color. Start with separate development shops for separate B2B and B2C assemblies. Collections organize products; they do not restrict buyer access. The base B2B product-import group supplies equipment content; company prices and availability are provisioned by the separate `b2b-companies` migration graph and consumed by the B2B frontend recipe.

## Configure an import target

Copy `.env.example` to `.env` in this directory. Configuration is loaded from this package-local file; existing shell environment values take precedence. The importer is pinned to Admin API `2026-10` and these fixtures use USD. It checks that every base product price matches the shop currency, plus the active location, accessible publication and published locales before creating definitions. Custom source catalogs can use the shop's configured base currency; money is encoded at that currency's native minor-unit precision. The shop primary locale must match the catalog default locale. Catalog preflight enables and publishes the translation languages required by the selected catalog, including French for both starter catalogs. It resolves native ISO codes from Shopify, reuses languages already enabled, and preserves the primary language and unrelated languages. Unsupported languages and conflicting regional mappings fail before language writes. A rerun resumes an enabled-but-unpublished language after a partial failure.

Markets and currency settings can be configured before importing through the provider's `commerce project provision` command; see the [provider setup guide](../README.md#setup). That command reads the Stores declared in Commerce Core and the explicit Store-to-Market bindings in `../store.ts`. It needs additional `read_markets`/`write_markets` Admin scopes; it does not infer Markets from locales or catalog prices. It does not change the shop's base currency or run this import.

Set `SHOPIFY_ADMIN_CLIENT_ID` and `SHOPIFY_ADMIN_CLIENT_SECRET` for the installed Admin app; the importer exchanges them for a token on demand and caches it until before expiry. Use an app with product, inventory, location and publication access: `read_products`, `write_products`, `read_inventory`, `write_inventory`, `read_locations`, `read_publications`, `write_publications`, `read_files`, `write_files`, `read_translations`, `write_translations`, `read_locales`, `write_locales`. The app and shop must satisfy Shopify's client-credentials requirements described in the [Admin credentials guide](../README.md#runtime-admin-credentials). Alternatively supply a separately managed Admin token in `SHOPIFY_ADMIN_ACCESS_TOKEN` and omit the client secret. Never put the client secret in the access-token variable. Use the Headless storefront's publication ID and the inventory location that will fulfill test orders. Admin credentials are separate from Storefront and Customer Account credentials.

The CLI can plan and list definitions without credentials. Composition installs the files; it never executes the import.

Catalog prerequisites also provision the `commerce.store_key` Order metafield definition used by hosted checkout. Grant `read_orders` and `write_orders` to the provisioning app in addition to the catalog scopes above. The definition enables native cart-to-order copying and Admin filtering; both B2C and B2B imports install it. It is independent of the product attribute model and does not create orders or assign company pricing groups. See [Store attribution](../README.md#cart-and-checkout).

Before testing the imported catalog, follow the provider's [Headless Storefront permission setup](../README.md#setup). In particular, enable `unauthenticated_read_product_inventory` on the storefront that issued the web app's private token. The Admin import scopes above do not grant that access. The final import stages publish products, the grouping collection and category collections to `SHOPIFY_CATALOG_PUBLICATION_ID`; that ID must belong to the same Headless storefront.

## Run from the workspace root

```sh
pnpm --filter @repo/commerce-shopify catalog run --group b2c --with-dependencies --plan
pnpm --filter @repo/commerce-shopify catalog run --group b2c --with-dependencies
pnpm --filter @repo/commerce-shopify catalog status --group b2c
pnpm --filter @repo/commerce-shopify catalog messages --group b2c
```

For the equipment catalog, substitute `--group b2b`. The same commands work in a composed customer workspace. Review all item errors after execution. A plan displays dependency order; it does not execute the mapping or validate remote permissions.

Each group starts with catalog language provisioning and metafield definitions, followed by its grouping collection and categories, products, and a final stage that resolves references, waits for images, registers translations, sets inventory, assigns collections and publishes. Products become visible only when their final stage succeeds. Saved tracking records hold Shopify IDs, not credentials. Use a persistent `.migrate` directory for the same import target; its path includes a hash of the shop, publication and location so progress cannot silently carry over to another target.

## Reruns and recovery

Normal runs skip unchanged successful items and retry eligible failures. Run the same group again after a transient failure, or select failed items explicitly:

```sh
pnpm --filter @repo/commerce-shopify catalog run --group b2c --with-dependencies --failed
```

Edit `commerce-core/catalog/b2b.json` or `commerce-core/catalog/b2c.json` to change the source data. See the [domain catalog format](../../commerce-core/catalog/README.md) for validation and generated tool inputs. Product handles and SKUs are stable identities. The importer reconciles products by handle, reuses variant IDs by SKU, preserves other metafields and tags, and checks its ownership marker before updating an existing product or collection. Unexpected variants require reconciliation before another import; the importer does not silently delete them. An interrupted collection assignment or stock write can be retried after reading current state. Inventory writes use Shopify's required idempotency directive and compare-and-swap when updating existing stock.

The fixture quantity is authoritative when an item's final stage runs. An explicit update or an edited product can therefore reset that seed product's stock after test purchases. Use these imports for initial development data, not as ongoing inventory synchronization.

If a resource was deleted outside the importer, recreate/reconcile it and explicitly reprocess the selected group:

```sh
pnpm --filter @repo/commerce-shopify catalog run --group b2c --with-dependencies --update
```

The definitions do not implement automatic rollback or orphan deletion. Removing a fixture does not delete an existing Shopify product. Keep the saved state when diagnosing failures. Migrate SDK's `--limit` applies independently to each definition; use a complete prerequisite run before running a dependent stage that needs all related products.

## Attribute mapping

Core's generated schemas remain the authority for the domain model. Equipment uses the existing equipment types; `outdoor-product` adds typed material, weight in grams, volume in milliliters, care and insulation. Its schema is declared in Core’s provider-neutral `catalog/product-model.json`, alongside the equipment types. Core generates the application schemas; this provider derives its metafield definitions, codecs and queried identifiers from that same model. Commercetools imports these same domain files using its own catalog definitions.

The `commerce.productType` product metafield selects the Core schema. Products without it retain generic behavior; an unknown declared type fails. Descriptive attributes use individual typed `commerce` metafields with Storefront `PUBLIC_READ` definitions. Variant values override product defaults. Equipment Model/Color and outdoor Size/Color retain their stable keys in those metafields. The importer assigns explicit native option positions and joins imported variant SKUs with Admin `selectedOptions.optionValue.id` to record domain key → native option/value ID bindings in the public provider-owned `commerce_shopify.optionBindings` JSON metafield. The Storefront query fetches native option IDs and their names under `@inContext(language: ...)`. The reader joins by IDs and uses those returned strings for selection names, values and selected enum labels. It does not infer keys from translated text or rebuild option translations from Core. Core option keys remain canonical across both providers. Core regular/discounted minor-unit prices map to Shopify price and compare-at price. Source attributes are variant-owned; the runtime also accepts product defaults. Related product keys in the source become Shopify product IDs after product import. Source data and final Storefront projections are validated against Core.

Native options supply shared product selection and compact cart summaries; Shopify's synthetic `Title: Default Title` option is hidden. Core shopping UI is unchanged. Importing a descriptive attribute does not automatically add a new specification display to the product page.

## Verification

Tests run both groups through the real Migrate SDK with an in-memory store and test dependency order, ID references, retries and unchanged-item skipping. Shopify destination tests use controlled Admin responses, and product tests round-trip both datasets through the Storefront mapping. Remote provisioning and checkout still require the configured Shopify development shop.

References: [Migrate SDK CLI](https://migrate-sdk.dev/docs/operate/cli), [Shopify productSet](https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/productSet), [Storefront metafields](https://shopify.dev/docs/storefronts/headless/building-with-the-storefront-api/products-collections/metafields), [inventory idempotency](https://shopify.dev/docs/api/usage/idempotent-requests).

## Images, categories and translations

Variant image arrays map to product files and a native primary variant image. Stable filenames derived from product key and source URL allow retries to reuse file IDs; new files use `RAISE_ERROR` on a filename collision. The final stage checks for ready images six times at two-second intervals. If processing still has not completed, it fails that item for a later retry and does not publish it. Failed or ambiguous file matches require reconciliation.

Image source URLs must have an explicit filename extension that Shopify can match to the uploaded filename. For example, use `https://placehold.co/1200x1200.png?text=Product`, not the extensionless `/1200x1200/png` endpoint. The importer preserves the source extension and rejects extensionless sources instead of assuming PNG.

The ordered complete gallery is written to `commerce.variantImages`, a public `list.file_reference` variant metafield, because Shopify's native variant image is singular. The Storefront query resolves those references into Core's existing `images` array. Empty source galleries clear the managed reference list. Updating a seeded product replaces its associated source files; unused file-library resources are not deleted.

Category keys become separately owned manual collections. The final stage reconciles memberships in this import's category collections and preserves other collections. Public collection markers distinguish those categories from the dataset's grouping collection in Core Product Detail. This is merchandising categorization, not Shopify's standard product taxonomy. Category hierarchies are not modeled. Collection pages exceeding 250 memberships and gallery reference pages exceeding 250 entries fail explicitly rather than truncating the domain projection.

Product/category translations use `translatableResource` digests followed by `translationsRegister`. The final product migration also reads native Product Option and Product Option Value IDs and registers their name translations from the Product Model's attribute labels and enum labels. Only enum choices present on that product are imported. Numeric/text option values keep their original content; arbitrary attribute text and image alt text are not translated by this mapping.

The catalog's languages are its default locale plus the translation locales used by any of its products or categories. These languages drive native locale provisioning before metafield definitions are written; `--plan` only displays migration order and makes no locale requests or changes. Option translations are imported for those languages when supplied by the model; other model languages do not require enabling extra shop languages. Both starter catalogs include French option labels and color labels. Missing model labels retain the base-language display. Attribute keys and enum keys are never translated. Metafield definition names use the model's default language; translated domain display labels remain in Core.

Locale resolution prefers an enabled exact locale and then its language code (`fr-FR` to `fr`). Distinct regional labels mapping to the same Shopify locale are rejected; Market-specific translations need a separate strategy. Missing published languages stop preflight. Missing option resources or digests and rejected translations fail the product's final migration before publication. Retrying uses the existing option resources. Supplied translations are upserted; removing a locale from JSON does not delete existing translations. Storefront queries use the selected language context. Native names may be edited or translations retained in Shopify without changing the stored domain keys or making their identity ambiguous.

The migration source revision includes the Product Model and catalog languages, so editing model labels or adding a catalog language reprocesses products in the selected group. Version 4 reprocesses earlier records to install native ID bindings and option translations. Rerun the import before reading typed products created by an earlier importer; a missing or stale binding fails explicitly rather than guessing from labels. As with other final-stage reruns, this reapplies the source inventory quantities; review the plan before running against a shop used for purchases.

References: [product files](https://shopify.dev/docs/api/admin-graphql/2026-10/input-objects/FileSetInput), [translation registration](https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/translationsRegister), [translatable option resources](https://shopify.dev/docs/api/admin-graphql/2026-10/enums/TranslatableResourceType).

The starter Admin preservation read is bounded to 20 variants, 20 metafields per owner and 100 collection memberships. Larger resources fail before reconciliation rather than losing unread fields. These bounds keep nested reads small under Shopify's [single-query cost limit](https://shopify.dev/docs/apps/build/apis/graphql-admin/rate-limits); larger catalogs need a paginated or bulk import path.

## Custom models and sources

See the [agent authoring workflow](../../commerce-core/catalog/README.md#agent-authored-product-models-and-catalogs) for model JSON, validation, code generation, and `COMMERCE_CATALOG_NAME`/`COMMERCE_CATALOG_FILE`. Custom source groups use `catalog-NAME` as their grouping collection handle. Product Types and attributes are read from the installed model; attribute reads use typed GraphQL identifier variables instead of a fixed field list. Custom product-reference attributes resolve after all product imports.

## Company assortments and fixed prices

The [company import guide](../../commerce-b2b/catalog/README.md) describes Core products, selling configuration and Business Unit assignments. Set `COMMERCE_B2B_ASSIGNMENTS_FILE` to the absolute path of the company assignments. Copy `b2b-bindings.example.json`, replace its Company ID placeholders and set `COMMERCE_B2B_BINDINGS_FILE` to the copied file's absolute path. Company locations and customer-contact memberships must already exist. By default the importer expands each bound Company into all its locations; `companyLocationIds` optionally restricts a binding to explicitly selected locations owned by that Company. Native IDs and Market handles are explicit provider configuration.

```sh
pnpm --filter @repo/commerce-shopify catalog:b2b run --group b2b-companies --with-dependencies --plan
pnpm --filter @repo/commerce-shopify catalog:b2b run --group b2b-companies --with-dependencies
```

The Migrate graph imports product definitions, content, stock and source publication before reconciling the complete company Markets setup. Plan reads and validates local sources/bindings and the dependency graph; it makes no Shopify requests. The setup reconciles as one versioned migration item so company moves can revoke the old policy before completing the new setup. Writes are not transactional across native resources; inspect failures and rerun after correcting them.

Each company references one Company Pricing Group. Setup creates a company-location B2B Market with a pricing-only Catalog/PriceList per group/currency. It creates no company product publication. Shopify resolves company prices while public products remain governed by the regional Market and Headless sales-channel publications. Existing regional publication-only catalogs remain independent of company pricing.

The Admin token needs product import access, `read_companies`, `read_markets`, `write_markets` and publication management. The shop must have native Companies, the new B2B Markets functionality, and the assumed Plus capabilities. The importer does not activate plan features, configure shipping/payment gateways, or create company contacts.

Exact handles identify Market bindings; optional `marketId` pins an existing native resource. Catalog technical titles are deterministic import identities, scoped to the selling profile, policy kind, key and currency. Product native IDs resolve through source handles and ownership tags, and variant native IDs through exact unique SKUs. Source product display labels are never used to recover IDs.

Before writing, setup checks company/location ownership, complete source products, existing Market conditions/currency and separately managed Catalogs. Direct active company-location Catalogs are rejected because they outrank Market prices. The importer reconciles location additions and removals, including newly created locations when binding the whole Company. Configured pricing groups without assigned companies are made draft; omitted bindings do not trigger resource cleanup.

Fixed price input covers the public Store assortment and is batched in groups of 250. Source products support 250 fully read variants and managed Markets support 250 fully read locations; truncated reads fail. Company setup does not change product publication. Keep existing regional Market catalog configuration for market-specific availability.

The frontend B2B recipe now queries verified company-location context for product discovery, cart and hosted checkout. Use the B2B recipe rather than the guest recipe for company shopping. [Frontend setup](../README.md#company-purchasing-and-b2b-markets).

Native references: [Market creation](https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/marketCreate), [Market condition updates](https://shopify.dev/docs/api/admin-graphql/2026-10/input-objects/MarketConditionsUpdateInput), [independent pricing and assortments](https://shopify.dev/docs/apps/build/markets/catalogs-different-markets#two-catalog-pattern-for-scale), [headless company buyers](https://shopify.dev/docs/storefronts/headless/bring-your-own-stack/b2b).
