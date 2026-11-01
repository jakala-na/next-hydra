# Company catalog imports

The starter uses one heavy machinery product source in Commerce Core: compact excavators, mobile lifts, a pallet truck and a replacement attachment (four products, six variants). English/French content, categories, attributes, stock and placeholder images remain shared by both provider importers.

The new composition separates three JSON inputs:

| Input | Owner | Meaning |
| --- | --- | --- |
| `commerce-core/catalog/b2b.json` | Commerce Core | Product model values, SKUs, merchandising content and initial inventory |
| `commerce-core/catalog/b2b-selling.json` | Commerce Core | Explicit Store/locale/currency tuples, assortments and fixed prices |
| `commerce-b2b/catalog/assignments.json` | Commerce B2B | Business Unit keys assigned to Company Pricing Groups in a Store |

Provider `catalog/b2b-bindings.example.json` files bind assignment keys to explicit native resources. Keep provider IDs, native channels and credentials out of the shared JSON. A Business Unit key is a provisioning reference; it never establishes a shopper's membership or authority.

| Store/market | Public assortment | Company attachment price |
| --- | --- | --- |
| Earthworks | Excavator models and replacement attachment | USD 150.00 |
| Warehouse | Mobile lifts, pallet truck and replacement attachment | USD 165.00 |

The same attachment product/SKU is used in both assignments. Company assignments reference `pricingGroupKey`; each group references `priceListKeys` with at most one list per currency. Each Store explicitly selects `assortmentKey` in the selling profile. Companies select a pricing group and Store; all companies shopping in that Store see the same market products. Company assignments do not contain `assortmentKey`. Every variant in each assortment has a fixed price; missing prices fail validation instead of falling back to a public price. Product imports preserve other price scopes. The selling profile declares dedicated `earthworks-store` and `warehouse-store` contexts in USD with `en-US`; currency is not derived from the locale. The first is the explicit default in this profile. These Stores do not replace the application's existing Core configuration automatically.

## Run

1. Configure the selected provider's normal catalog import credentials and source target in `catalog/.env`.
2. Set `COMMERCE_B2B_ASSIGNMENTS_FILE` to the absolute path of this package’s `catalog/assignments.json` (or your own assignments). Copy the provider’s `b2b-bindings.example.json` and set `COMMERCE_B2B_BINDINGS_FILE` to its absolute path. Shopify requires real, existing Company IDs and expands their locations. Commercetools binds channel keys and creates missing native channels/Stores/Company Business Units.
3. Review and run the selected provider's complete dependency graph:

```sh
pnpm --filter @repo/commerce-commercetools catalog:b2b run --group b2b-companies --with-dependencies --plan
pnpm --filter @repo/commerce-commercetools catalog:b2b run --group b2b-companies --with-dependencies
```

Substitute `@repo/commerce-shopify` for Shopify. Binding completeness is required even for planning, while API credentials are only resolved on execution. Planning checks the graph and local input, not remote access or resource compatibility. No import is executed by composition.

Set `COMMERCE_SELLING_CATALOG_FILE` to provide a custom selling profile. `COMMERCE_B2B_ASSIGNMENTS_FILE` always selects the company assignments explicitly. The existing paired `COMMERCE_CATALOG_NAME`/`COMMERCE_CATALOG_FILE` variables select custom product content. References must match across the three inputs. Programmatic authoring uses `decodeSellingCatalog`, `sellingCatalogJsonSchema`, `CompanyCatalogAssignments`, `companyCatalogAssignmentsJsonSchema` and `companyCatalogPlans` through `@repo/commerce-core/catalog/selling` and `@repo/commerce-core/catalog/company`. Core owns these shared provider-facing schemas; B2B owns the sample company assignments and company workflows. Providers do not depend on the B2B workflow package.

Company jobs depend on successful product publication. Commercetools tracks each assignment separately and runs company jobs sequentially. Shopify reconciles all assignments together so that a company can move between shared pricing groups. Both include the selling source and binding revision in migration identity. Failed setup can be retried without recreating products. Inspect partial results before retrying an uncertain native mutation. Native writes across resources are not transactional. Initial source-product publication can reset source inventory when explicitly reprocessed; company provisioning initializes missing inventory entries and preserves existing quantities.

## Shopping verification

For Commercetools, select the selling profile's Store configuration in Core and use verified Associate memberships in the provisioned Business Units. Discovery and Cart use the selected Business Unit's native Customer Group assignments for pricing; companies share the Store's sales channel. Native Store Product Selections constrain the public market assortment; Product Search returns the matching variants without application-side company filtering. Different company pricing groups can share that same assortment. The company-member workflows continue to own membership creation and verification.

For Shopify, the `commerce-shopify-b2b` recipe supplies verified company purchasing, company-context product prices, separate company carts and hosted checkout. Import creates shared price-only B2B Markets. Product availability stays with the regional Markets and Headless publication, and company setup does not publish or unpublish products. Companies, company locations and buyer contact access must already exist; import does not grant employee membership. The guest B2C recipe does not provide company buying authority.

Provider details and limits: [Commercetools](../../commerce-commercetools/catalog/README.md#company-assortments-and-fixed-prices), [Shopify](../../commerce-shopify/catalog/README.md#company-assortments-and-fixed-prices). Unit and native HTTP fixtures verify provisioning and recovery; real account permissions, indexing, buyer access and purchases need the configured sandboxes.
