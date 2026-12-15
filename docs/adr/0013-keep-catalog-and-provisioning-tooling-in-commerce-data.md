# Keep catalog and provisioning tooling in Commerce Data

Status: Accepted

Replaces the earlier position, recorded in the provisioning guide, that data provisioning needs no package of its own.

## Context

Commerce Core held three unrelated things in its `catalog/` and `provisioning/` folders: the Product Model that the storefront reads at runtime, the tooling that imports catalog, customer, tax and shipping JSON through the selected provider, and the starter catalogs with their source images. Because the tooling lived in Core, Core depended on `migrate-sdk` and `@repo/cli-core`, provider packages reached into Core through paths that were not domain entry points, and the boundary check needed a growing list of exceptions for them.

## Decision

The Product Model stays in Commerce Core, under `product/`, together with the generator that writes the storefront's Product Type schemas from it (`pnpm --filter @repo/commerce-core product-model generate`). A project that changes its Product Model needs that command whether or not it imports data.

A separate package, `@repo/commerce-data`, owns the data a project is set up with and the code that imports it. It runs only from the CLI or from tests:

- input schemas for catalogs, Store setup (Stores with their Assortments, Catalog Price Lists and Company Pricing Groups), company assignments, tax, shipping and customers;
- file loading and the setup migration that both provider CLIs run, in `migrate.ts`;
- the starter B2B and B2C catalogs, their Store setup and tax files and source images, under `demo/`.

Commerce Data depends on Commerce Core for every entity definition. It defines input transports, not a second entity model. Provider packages keep their native mappings and migrations. Commerce B2B and Commerce B2C keep their own customer and company seed files.

The starter catalogs stay together in Commerce Data. Both provider test suites use both catalogs as fixtures, and the tooling loads both by default, so assigning each catalog to a purchasing package would require recipe-specific fixtures and explicit catalog paths for a saving of only unused image files.

## Boundaries

- Commerce Core must not depend on `@repo/commerce-data`, `@repo/cli-core` or `migrate-sdk`.
- Providers import Commerce Core only through domain entry points. The one exception is a provider's `cli/` folder, which may run the Product Model generator.
- `@repo/commerce-data` may be imported only from `catalog/`, `provisioning/`, `cli/`, `e2e/` and `testing/` folders, from test files, and from the CLI application. Application code must not import it.
- Registry items installed without the `commerce-data` add-on must not import `@repo/commerce-data`.

`checkCommerceBoundaries` in `create-next-hydra` enforces the first three for every package, including both providers. The composition tests enforce the fourth for each provider and purchasing choice.

## Consequences

The storefront, API and Admin applications never load the import tooling or the starter data. Removing Commerce Data therefore cannot change application behavior; it affects only the CLI data commands, the provider code behind them and the tests that use the starter catalogs.

Nothing the storefront needs at runtime or at build time is left in Commerce Data, so the package can be removed from a project that brings its own data.

## Optional installation

Commerce Data is the `commerce-data` add-on. A composition that selects it also receives, for the selected provider and purchasing choice:

- the provider's `catalog/` and `provisioning/` folders and its `commerce data` command;
- the Commerce B2B `catalog/` and `provisioning/` folders, or the Commerce B2C `provisioning/` folder, with their example customers and companies;
- the CLI bindings that let `cms data setup` link content to imported categories;
- the provider tests that read the starter catalogs.

A composition without the add-on has none of these and no dependency on `@repo/commerce-data`. The `standard` preset and the commerce workspaces in this repository select it. `scripts/sync-registry-files.ts` assigns those folders to the data items as a whole, so a new import file cannot end up in the always-installed provider item.
