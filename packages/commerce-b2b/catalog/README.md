# Company catalog imports

The starter uses one heavy machinery product source in Commerce Core: compact excavators, mobile lifts, a pallet truck and a replacement attachment (four products, six variants). English/French content, categories, attributes, stock and placeholder images remain shared by both provider importers.

The new composition separates three JSON inputs:

| Input | Owner | Meaning |
| --- | --- | --- |
| `commerce-core/catalog/b2b.json` | Commerce Core | Product model values, SKUs, merchandising content and initial inventory |
| `commerce-core/catalog/b2b-selling.json` | Commerce Core | Explicit Store/locale/currency tuples, assortments and fixed prices |
| `commerce-b2b/catalog/assignments.json` | Commerce B2B | Business Unit keys assigned to Company Pricing Groups in a Store |

Provider `catalog/b2b-bindings.example.json` files bind assignment keys to explicit native resources. Keep provider IDs, native channels and credentials out of the shared JSON. A Business Unit key is a provisioning reference; it never establishes a shopper's membership or authority.

| Store | Locale and currency | Assortment | Business Units and pricing groups | Attachment price |
| --- | --- | --- | --- | --- |
| `earthworks-store` | `en-US`, USD | Excavators and attachments | Earthworks and Earthworks Service, Gold Dealers | $150.00 |
| `earthworks-store` | `en-US`, USD | Excavators and attachments | Earthworks Parts, Standard Dealers | $165.00 |
| `warehouse-store` | `en-US`, USD | Lifts, pallet trucks and attachments | Warehouse Supply, Standard Dealers | $165.00 |
| `france-store` | `fr-FR`, EUR | Lifts, pallet trucks and attachments | Manutention France, Standard Dealers | €145.00 |

Every row prices the same attachment SKU, `ATTACH-STD`. In Earthworks, the manager can shop as Earthworks or Earthworks Parts to compare Customer Group pricing in the same Store. Standard Dealers uses the USD list in the two US Stores and its EUR list in France. The French Store shows the existing French product and category content.

Each Store selects its assortment in the selling profile. Company assignments select the Store and pricing group, with a fixed price for every visible variant. Select these Store, locale and currency combinations in the application's Core Store configuration to shop the fixture. If you already have local binding files, add the Earthworks Parts and France entries from the examples and retain your existing native bindings.

## Run

1. Configure the selected provider's destination and credentials in `catalog/.env`.
2. Copy the provider's `b2b-bindings.example.json` to `b2b-bindings.json` beside `b2b.migrate.config.ts`. The starter config already points to the bundled product, selling and company assignment files. Shopify requires existing Company IDs and expands their locations. Commercetools uses the channel keys to provision Channels and Stores before provisioning Business Units.
3. Review and run the selected provider's complete dependency graph:

```sh
pnpm --filter @repo/commerce-commercetools catalog:b2b run --all --plan
pnpm --filter @repo/commerce-commercetools catalog:b2b run --all
```

Substitute `@repo/commerce-shopify` for Shopify. Binding completeness is required even for planning, while API credentials are only resolved on execution. Planning checks the graph and local input, not remote access or resource compatibility. No import is executed by composition.

For project-owned data, use the [catalog migration factory](../../commerce-core/catalog/README.md#agent-authored-product-models-and-catalogs) in your `migrate.config.ts`. Pass `company: { assignmentsFile, sellingFile, bindingsFile }` with paths to those documents. The selling document's `sourceCatalog` must match a key in `catalogs`. Run the whole graph with `pnpm exec migrate run --all` from that package. Programmatic authoring uses `decodeSellingCatalog`, `sellingCatalogJsonSchema`, `CompanyCatalogAssignments`, `companyCatalogAssignmentsJsonSchema` and `companyCatalogPlans` through `@repo/commerce-core/catalog/selling` and `@repo/commerce-core/catalog/company`.

Company jobs depend on the source catalog. Commercetools resolves Product IDs from successful selection-membership records before applying company assignments. Its standalone command tracks each assignment separately and runs the assignments sequentially. Shopify tracks Markets, Catalogs, Price Lists, fixed prices and location membership separately. Pricing Catalogs remain draft until the location moves and their prices are ready. Both include the selling source and binding revision in migration identity. Failed setup can be retried without recreating products. Inspect partial results before retrying an uncertain native mutation. Native writes across resources are not transactional. The source inventory migration reconciles source quantities when an item is processed. The commercetools market inventory migration initializes missing entries and preserves existing quantities independently of Store assortment and pricing.

## Shopping verification

For Commercetools, select the selling profile's Store configuration in Core and use verified Associate memberships in the provisioned Business Units. Discovery and Cart use the selected Business Unit's native Customer Group assignments for pricing; companies share the Store's sales channel. Native Store Product Selections constrain the public market assortment; Product Search returns the matching variants without application-side company filtering. Different company pricing groups can share that same assortment. The company-member workflows continue to own membership creation and verification.

For Shopify, the `commerce-shopify-b2b` recipe supplies verified company purchasing, company-context product prices, separate company carts and hosted checkout. Import creates shared price-only B2B Markets. Product availability stays with the regional Markets and Headless publication, and company setup does not publish or unpublish products. Companies, company locations and buyer contact access must already exist; import does not grant employee membership. The guest B2C recipe does not provide company buying authority.

Provider details and limits: [Commercetools](../../commerce-commercetools/catalog/README.md#company-assortments-and-fixed-prices), [Shopify](../../commerce-shopify/catalog/README.md#company-assortments-and-fixed-prices). Unit and native HTTP fixtures verify provisioning and recovery; real account permissions, indexing, buyer access and purchases need the configured sandboxes.
