# Shopify product search

Selecting Shopify and Algolia installs this integration through recipes for either B2C or B2B. The shared Product Card, search UI, Content search and Query Suggestions remain in their existing packages. No indexing worker lives in the application.

## Product and company search

Consumer searches use public market prices. Company searches match the verified selected Shopify Company Location against the configured B2B pricing Markets' native membership conditions. The adapter then filters `priceAudienceIds` to that group. No group selector comes from browser parameters. The same numeric `price` field powers filters and the ordinary shared sort replicas for every group. The transformer emits one public record and one copy per applicable shared pricing group, with stable IDs such as `VARIANT_ID::group:gold-dealers`. Hundreds of companies sharing two groups still produce at most three records per Variant, with no company-specific indices or replicas.

Groups come from the existing `SHOPIFY_COMPANY_PURCHASING_POLICIES` configuration, which explicitly binds a domain pricing-group key to a native Market and Market Catalog per Store/locale/currency. Provisioning reads those Markets' company-location memberships and embeds the projection configuration into the owned transformation. It requires one active price-only Catalog and explicit location membership in each group Market; it does not infer groups from role names, company labels or equal prices. At runtime, the provider checks only the current Store/locale's configured pricing Markets, lazily when search is used. It checks native company-location membership pages until the selected location is found or membership is exhausted, retaining only that match. It does not build a company-to-group map or query every shop Market. Each matching Market must still have the configured active price-only Catalog and currency. `CompanyLocation.catalogs` is not used because it excludes Market Catalogs inherited through B2B Markets. Public Product Detail and native company catalog queries do not require this search lookup.

Native `clids` and `_bp` supply visibility and resolved company prices during transformation, then are discarded. Every visible member of a group must agree on price, currency and assortment; divergent company overrides fail the reindex rather than choosing an arbitrary member's price. A missing native price override uses the public market price only for a location explicitly present in `clids`, matching the native connector's retail fallback. Groups with no visible members emit no copy. Company-context Product, Content and Query Suggestions queries disable analytics so they do not feed shared public suggestions. Normalized results contain only the selected group's Product Card.

Provisioning requires variant-level indexing so combined attribute filters always match a single purchasable Variant. Product-level indexing can combine attributes from different Variants, so it is rejected before resources are written. The pure mapper also understands legacy product-level records for compatibility. Public records keep their native `objectID`; group records add the deterministic pricing-group suffix. All copies retain the native Product ID for distinct results. Product and Variant IDs are never recovered from labels or SKUs. Native inventory flags, translated title/handle, images and market prices become the domain Product Card. Collection handles support the category facet. Localized category titles are not present in the connector's Product payload, so the mapper leaves the result's category-label list empty rather than inventing names. The Product Model supplies the attribute facets, their labels and enum key definitions. Every declared attribute is read from its exact `commerce.*` metafield. Numeric, integer, boolean, text, enum, list and Product reference values are validated, with Variant metafields overriding Product values. Native localized text stays unchanged; enum identity is its declared key, never a reverse lookup from a translated label. Product-level records aggregate the effective values of their nested Variants. The Shopify recipe installs these model attribute filters into the shared discovery UI; commercetools retains its existing base filters until it supplies equivalent per-Variant matching. Empty attribute filters are hidden in the storefront.

Consumer Product Cards use the native Product minimum price (`variants_min_price`, or the variant Market projection's `variant_min_price`). The current Variant's price stays separate for search filtering and sorting. The consumer path also checks whole-Product availability: when a displayed Variant is unavailable, it checks those Product IDs for any available sibling in one additional Algolia request batch. That check ignores the original query's Variant filters, does not generate search analytics, and leaves result order, totals and facets intact. A Product is available if any indexed Variant is available, including variants sold without tracked stock or with backorders enabled. Stock counts are never used to guess that flag. Content-only queries, empty Product results and pages of available Variants need no additional lookup. Product-level source records already carry aggregate availability and use the same lookup.

## Connect the managed source

1. Install **Algolia AI Search & Discovery** in Shopify and connect it to your Algolia application. This establishes source authentication and Shopify synchronization. Creating a standalone unauthenticated Shopify source in our CLI is not a substitute for app installation.
2. Publish the products to **Online Store as well as Headless**. The managed connector only indexes Online Store products.
3. Keep the app in **Variant-level indexing** mode and enable **Markets indexing** for the countries, currencies and languages explicitly configured in `packages/commerce-shopify/store.ts`. Enable only the contexts you want to provision initially. Provisioning checks these against the installed Products tasks and reports missing or ambiguous bindings.
4. Provisioning adds all Product Model metafields to its own indexing tasks using their exact `commerce` namespace and keys. B2B recipes also require **Include B2B company location data** in the app. Enable it and run its B2B re-sync/reindex before provisioning search. Native metafield translations require activation by Algolia support. Ordinary translated product titles and handles do not imply translated custom metafields.
5. Add the following bootstrap variables to a private env file:

```dotenv
ALGOLIA_APPLICATION_ID=...
ALGOLIA_ADMIN_API_KEY=...
ALGOLIA_REGION=us
SHOPIFY_STORE_DOMAIN=your-store.myshopify.com
SHOPIFY_ADMIN_CLIENT_ID=...
SHOPIFY_ADMIN_CLIENT_SECRET=...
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

Provisioning reads the existing Shopify source and its market/metafield configuration, creates separate owned transformations/destinations/tasks, runs an initial full replacement and waits for success before publishing the restricted runtime key. It preserves app-owned indices, tasks, settings and source feature flags. B2C keeps one-to-one subscription updates. B2B uses a daily full replacement (`0 2 * * *`) rather than incremental subscriptions: source deletions identify the original Variant, while group copies have different IDs. Full replacement removes obsolete copies after product deletion, unpublication or a changed group set. Run provisioning again for an immediate refresh. The scheduled run refreshes products using the last provisioned group membership snapshot; adding/removing group members or changing group bindings requires provisioning again. This path does not claim real-time B2B indexing.

Each owned Product primary is `products--STORE--LOCALE`, optionally prefixed, with two price replicas per currency shared by public and group records. The restricted server Search key contains only the normal graph's exact index names, without wildcards or per-company extensions. Request context derives Store from configured locale. The shared Product Model controls the attribute facet declarations; CMS and shared Content/Query Suggestions keep their existing composition.

The managed Shopify source still extracts native per-location B2B data before transformation. Group fanout removes those maps from our owned index records; it does not change the app-owned default indices, Shopify extraction cost or the managed app's documented B2B limitations. Large source payloads and app-owned record limits need live validation. An independent group/price-list extraction connector would be a separate step if the native source becomes the bottleneck.

## Live acceptance

Verify a real product appears in `/search` and `/products`, opens the correct Product Detail, updates after a title/variant change, and disappears after Online Store unpublication or deletion. Repeat in another configured market/language. Verify two signed-in company buyers see their own location prices and visibility, with numeric price filters and both sort directions; two companies in one group must share the same projection. Verify public prices after sign-out. Company cards use an additional batched query per displayed Product to obtain its minimum company price and aggregate sibling availability independently of the original Variant filters. Algolia does not automatically reindex B2B price/catalog changes; re-sync B2B data and reindex in the app, then re-run search provisioning to refresh the owned projections. Product and Variant metafield synchronization follows the managed connector; Variant-only metafield changes require its Sync with Algolia operation. Actual app access to additional tasks, schedule/subscription configuration, reindex completion, native Catalog resolution and deletion propagation require this live check; mocked API tests do not establish those provider behaviors.

References: [transformer fanout and stable IDs](https://www.algolia.com/doc/guides/sending-and-managing-data/send-and-update-your-data/how-to/transform-your-data-with-code), [Shopify transformations](https://support.algolia.com/hc/en-us/articles/46041583435793-How-can-I-use-data-transformations-when-indexing-my-data-from-Shopify-to-Algolia), [indexed schema and Online Store requirement](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/schemas), [Markets](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/markets), [metafields](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/metafields), [B2B limitations](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/b2b).
