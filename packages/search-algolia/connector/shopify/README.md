# Shopify product search

Selecting Shopify and Algolia installs this integration through recipes for either B2C or B2B. The shared Product Card, search UI, Content search and Query Suggestions remain in their existing packages. No indexing worker lives in the application.

## Product and company search

Consumer searches use public market prices. Company searches match the verified selected Shopify Company Location against the configured B2B pricing Markets' native membership conditions. The adapter then filters `priceAudienceIds` to that group. No group selector comes from browser parameters. The same numeric `price` field powers filters and the ordinary shared sort replicas for every group. The transformer emits one public record and one copy per applicable shared pricing group, with stable IDs such as `PRODUCT_ID::group:gold-dealers`. Hundreds of companies sharing two groups still produce at most three records per Product, with no company-specific indices or replicas.

Groups come from the existing `SHOPIFY_COMPANY_PURCHASING_POLICIES` configuration, which explicitly binds a domain pricing-group key to a native Market and Market Catalog per Store/locale/currency. Provisioning reads those Markets' company-location memberships and embeds the projection configuration into the owned transformation. It requires one active price-only Catalog and explicit location membership in each group Market; it does not infer groups from role names, company labels or equal prices. At runtime, the provider checks only the current Store/locale's configured pricing Markets, lazily when search is used. It checks native company-location membership pages until the selected location is found or membership is exhausted, retaining only that match. It does not build a company-to-group map or query every shop Market. Each matching Market must still have the configured active price-only Catalog and currency. `CompanyLocation.catalogs` is not used because it excludes Market Catalogs inherited through B2B Markets. Public Product Detail and native company catalog queries do not require this search lookup.

Native `clids` and `_bp` supply visibility and resolved company prices during transformation, then are discarded. Every visible member of a group must agree on the Product minimum price, currency and assortment; divergent company overrides fail the reindex rather than choosing an arbitrary member's price. A missing native price override uses the public market price only for a location explicitly present in `clids`, matching the native connector's retail fallback. Groups with no visible members emit no copy. Company-context Product, Content and Query Suggestions queries disable analytics so they do not feed shared public suggestions. Normalized results contain only the selected group's Product Card.

Provisioning requires product-level input from the managed Shopify source. Each native Product becomes one public record and one record per applicable pricing group; nested Variants are used to aggregate attributes, without creating additional search records. Public records keep the native Product `objectID`; group records add the deterministic pricing-group suffix. Requests select exactly one pricing audience, so each Product appears once without `distinct`. Native Product inventory flags, translated title/handle, images and market prices become the domain Product Card. Collection handles remain stable category filter keys. During `search provision`, Shopify Admin collection titles and published native translations are read once per requested provisioning language, following every collection page. Only locales selected by `--locale` need to be published in Shopify; other configured Store languages are not loaded. The snapshot is stored with the model and pricing context in the transformation's `CONFIGURATION` secret. Products join their native `collection_ids` to this snapshot; translated handles and display labels are never used for identity lookups. Missing translations use the native primary title. Market-specific translation overrides are not included in this language snapshot.

Each indexed record carries `categories: [{ key, label }]` and companion `categoryLabels` facet values encoding the same key/label pairs as JSON. The proxy requests that companion facet in the same audience-filtered search batch, decodes it and supplies display labels to the shared UI. Category filtering and URLs keep the original handle; counts still come from Algolia's category facet. Labels therefore cover facet options outside the current hits page, including disjunctive queries, without an additional Shopify or Algolia request or additional records. The full collection snapshot stays out of the response. Re-run `search provision` after adding or renaming collections or changing their translations; it refreshes the secret and fully reindexes products. A product referencing an unknown collection fails ingestion with that instruction instead of inventing a label.

The Product Model supplies the attribute facets, their labels and enum key definitions. Every declared attribute is read from its exact `commerce.*` metafield. Numeric, integer, boolean, text, enum, list and Product reference values are validated, with Variant metafields overriding Product values. Native localized text stays unchanged; enum identity is its declared key, never a reverse lookup from a translated label. Product records aggregate the effective values of their nested Variants. Facet counts describe matching Products for the selected audience. Combining filters means that the Product family contains the selected values; the values may belong to different Variants. Product Detail and Cart resolve the selected purchasable Variant. The Shopify recipe installs these model attribute filters into the shared discovery UI; commercetools installs the same Product Model filter controls through its own localized attribute projection. Empty attribute filters are hidden in the storefront.

Consumer records use native `variants_min_price` from the requested market currency. Company records use the Product's native `_bp.c_LOCATION.p` minimum for the selected pricing group, with the documented public-price fallback when no override exists. This is the minimum base price, not a volume-tier quote. Each record uses that same amount for numeric `price` filters, price sorting and `productCard.startingPrice`. Product availability comes directly from the native Product `inventory_available` flag, including Shopify's treatment of backorders and untracked stock. Search reads the indexed Product summaries in a single request, without additional minimum-price or sibling-availability queries.

## Connect the managed source

1. Install **Algolia AI Search & Discovery** in Shopify and connect it to your Algolia application. This establishes source authentication and Shopify synchronization. Creating a standalone unauthenticated Shopify source in our CLI is not a substitute for app installation.
2. Publish the products to **Online Store as well as Headless**. The managed connector only indexes Online Store products.
3. Select **Product** under **Indexing mode** in the app and enable **Markets indexing** for the countries, currencies and languages explicitly configured in `packages/commerce-shopify/store.ts`. Enable only the contexts you want to provision initially. Provisioning checks these against the installed Products tasks and reports missing or ambiguous bindings.
4. Provisioning adds all Product Model metafields to its own indexing tasks using their exact `commerce` namespace and keys. B2B recipes also require **Include B2B company location data** in the app. Enable it and run its B2B re-sync/reindex before provisioning search. Native metafield translations require activation by Algolia support. Ordinary translated product titles and handles do not imply translated custom metafields.
5. Add the following bootstrap variables to a private env file:

```dotenv
ALGOLIA_APPLICATION_ID=...
ALGOLIA_ADMIN_API_KEY=...
ALGOLIA_REGION=us
SHOPIFY_STORE_DOMAIN=your-store.myshopify.com
SHOPIFY_ADMIN_CLIENT_ID=...
SHOPIFY_ADMIN_CLIENT_SECRET=...
# The Admin app needs read_products and read_locales for the collection snapshot.
# B2B only: the existing explicit purchasing-policy bindings must be available to
# both this CLI and the storefront server (see commerce-shopify/company setup).
# The storefront runtime Admin app also needs read_markets for native membership checks.
# SHOPIFY_COMPANY_PURCHASING_POLICIES=[...]
# Optional if multiple installed Shopify sources match this shop:
# ALGOLIA_SHOPIFY_SOURCE_ID=...
```

The shop primary currency is read through the existing Shopify Admin client, which acquires and caches its token on demand. The selected market's currency comes from the explicit Store configuration. Money uses the currency's native minor-unit precision, consistent with Shopify's Product mapper; missing contextual prices fail rather than falling back to another currency.

## Provision and run

From the composed workspace root:

```sh
pnpm --silent --filter cli cli \
  --env-file "$PWD/.env.bootstrap.local" \
  search provision --locale en-US \
  --store local --output "$PWD/.env.search.local"
```

Repeat `--locale` for each configured language you want to index. `--dry-run` prints the local resource plan without contacting Algolia. An optional `--index-prefix` namespaces the owned indices; use a dedicated prefix when sharing an Algolia application between demos. Load the generated runtime credentials into `apps/web` using your normal environment setup. CMS search setup also needs the selected CMS projection's environment variables; Contentstack app installation remains the existing optional `--install-content-search-app` step.

Provisioning reads the existing Shopify source and its market/metafield configuration, creates separate owned transformations/destinations/tasks, runs an initial full replacement and waits for success before publishing the restricted runtime key. It preserves app-owned indices, tasks, settings and source feature flags. B2C keeps one-to-one subscription updates. B2B uses a daily full replacement (`0 2 * * *`) rather than incremental subscriptions: source deletions identify the original Product, while group copies have different IDs. Full replacement removes obsolete copies after product deletion, unpublication or a changed group set. Run provisioning again for an immediate refresh. The scheduled run refreshes products using the last provisioned group membership snapshot; adding/removing group members or changing group bindings requires provisioning again. This path does not claim real-time B2B indexing.

Each owned Product primary is `products--STORE--LOCALE`, optionally prefixed, with two price replicas per currency shared by public and group records. The restricted server Search key contains only the normal graph's exact index names, without wildcards or per-company extensions. Request context derives Store from configured locale. The shared Product Model controls the attribute facet declarations; CMS and shared Content/Query Suggestions keep their existing composition.

The managed Shopify source still extracts native per-location B2B data before transformation. Group fanout removes those maps from our owned index records; it does not change the app-owned default indices, Shopify extraction cost or the managed app's documented B2B limitations. Large source payloads and app-owned record limits need live validation. An independent group/price-list extraction connector would be a separate step if the native source becomes the bottleneck.

## Live acceptance

Verify a real product appears in `/search` and `/products`, opens the correct Product Detail, updates after a title/variant change, and disappears after Online Store unpublication or deletion. Repeat in another configured market/language. Verify two signed-in company buyers see their own location prices and visibility, with numeric price filters and both sort directions; two companies in one group must share the same projection. Verify public prices after sign-out. Verify that each Product appears once, the displayed starting price matches numeric filters and both price-sort directions, and native Product availability survives attribute refinements. Product and company summaries must already be present in the indexed records. Algolia does not automatically reindex B2B price/catalog changes; re-sync B2B data and reindex in the app, then re-run search provisioning to refresh the owned projections. Product and Variant metafield synchronization follows the managed connector; Variant-only metafield changes require its Sync with Algolia operation. Actual app access to additional tasks, schedule/subscription configuration, reindex completion, native Catalog resolution and deletion propagation require this live check; mocked API tests do not establish those provider behaviors.

References: [transformer fanout and stable IDs](https://www.algolia.com/doc/guides/sending-and-managing-data/send-and-update-your-data/how-to/transform-your-data-with-code), [Shopify transformations](https://support.algolia.com/hc/en-us/articles/46041583435793-How-can-I-use-data-transformations-when-indexing-my-data-from-Shopify-to-Algolia), [indexed schema and Online Store requirement](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/schemas), [Markets](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/markets), [metafields](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/metafields), [B2B limitations](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/b2b).

## Sale prices

Each record's scalar `price` is its effective minimum and drives sorting and filters. `productCard.regularStartingPrice` is included only when a higher compare-at amount can be paired with that minimum's variant. Primary-currency records use nested variant price/compare-at pairs; other currencies use each variant's `market_pricing_CURRENCY.price` and `compare_at_price`. B2B records use each matching variant's native location price pair and require group members to agree on the reference. Tied cheapest variants choose the lowest reference. A regular-priced tied variant suppresses the sale comparison.

Market records can retain shop-currency amounts at the top level even when they belong to a market-specific index. The transformation uses the configured currency's Product minimum for display and sorting, then reads the compare-at amount from a variant with that contextual selling price. Independent aggregate compare-at minima are never paired with the Product minimum. Missing or zero compare-at values yield no sale comparison. Product Detail uses the selected variant's contextual price and compare-at amount. Codes and automatic Cart discounts are evaluated on the Cart. Re-run `search provision` to deploy the updated transformation and reindex.
