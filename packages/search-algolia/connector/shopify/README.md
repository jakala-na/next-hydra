# Shopify product search

Selecting Shopify and Algolia installs this integration through recipes for either B2C or B2B. The shared Product Card, search UI, Content search and Query Suggestions remain in their existing packages. No indexing worker lives in the application.

## Initial scope

Search indexes public market products and prices. A company buyer uses the same public search catalog. Product Detail, Cart and Checkout continue to resolve that buyer's native company prices. Company-specific search price sorting and filtering are not implemented.

The source may emit variants or product-level records. Each emitted record keeps its native `objectID`; variant records use distinct Product IDs to show one result per Product. Product and Variant IDs are never recovered from labels or SKUs. Native inventory flags, translated title/handle, images and market prices become the domain Product Card. Collection handles support the category facet. Localized category titles are not present in the connector's Product payload, so the mapper leaves the result's category-label list empty rather than inventing names. Additional attribute facets are deferred; future mappings must read the explicit `commerce.*` metafields rather than infer attributes from tags or display option names.

Product Cards always use the native Product minimum price (`variants_min_price`, or the variant Market projection's `variant_min_price`). The current Variant's price stays separate for search filtering and sorting. The Shopify recipe also installs an availability wrapper: when a displayed Variant is unavailable, it checks those Product IDs for any available sibling in one additional Algolia request batch. That check ignores the original query's Variant filters, does not generate search analytics, and leaves result order, totals and facets intact. A Product is available if any indexed Variant is available, including variants sold without tracked stock or with backorders enabled. Stock counts are never used to guess that flag. Content-only queries, empty Product results and pages of available Variants need no additional lookup. Product-level source records already carry aggregate availability and use the same lookup.

## Connect the managed source

1. Install **Algolia AI Search & Discovery** in Shopify and connect it to your Algolia application. This establishes source authentication and Shopify synchronization. Creating a standalone unauthenticated Shopify source in our CLI is not a substitute for app installation.
2. Publish the products to **Online Store as well as Headless**. The managed connector only indexes Online Store products.
3. In the app, enable **Markets indexing** for the countries, currencies and languages explicitly configured in `packages/commerce-shopify/store.ts`. Enable only the contexts you want to provision initially. Provisioning checks these against the installed Products tasks and reports missing or ambiguous bindings.
4. Configure any required model metafields in the app using their exact `commerce` namespace and keys. Native metafield translations require activation by Algolia support. Ordinary translated product titles and handles do not imply translated custom metafields.
5. Add the following bootstrap variables to a private env file:

```dotenv
ALGOLIA_APPLICATION_ID=...
ALGOLIA_ADMIN_API_KEY=...
ALGOLIA_REGION=us
SHOPIFY_STORE_DOMAIN=your-store.myshopify.com
SHOPIFY_ADMIN_CLIENT_ID=...
SHOPIFY_ADMIN_CLIENT_SECRET=...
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

Provisioning reads the existing Shopify source and its market/metafield configuration, creates separate owned transformations/destinations/tasks, runs an initial full reindex and waits for success before publishing the restricted runtime key. It preserves app-owned indices, tasks, settings and source feature flags. Subscriptions process subsequent changes through the managed source. One-to-one output preserves native deletion identity; it does not fan out audience records or attempt a second raw-index copy pipeline.

Each owned Product primary is `products--STORE--LOCALE`, optionally prefixed, with public-price replicas per currency. Combined Product/Content Query Suggestions keep the normal Store/locale names. The request boundary derives Store from configured locale; the browser does not choose native indices or pricing audiences.

## Live acceptance

Verify a real product appears in `/search` and `/products`, opens the correct Product Detail, updates after a title/variant change, and disappears after Online Store unpublication or deletion. Repeat in another configured market/language. Verify a signed-in company buyer can use public search without changing its Cart or Checkout context. Actual app access to additional subscription tasks, reindex completion and deletion propagation require this live check; mocked API tests do not establish those provider behaviors.

References: [Shopify transformations](https://support.algolia.com/hc/en-us/articles/46041583435793-How-can-I-use-data-transformations-when-indexing-my-data-from-Shopify-to-Algolia), [indexed schema and Online Store requirement](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/schemas), [Markets](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/markets), [metafields](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/metafields), [B2B limitations](https://www.algolia.com/doc/integration/shopify/sending-and-managing-data/b2b).
