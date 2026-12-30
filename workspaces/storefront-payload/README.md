# Editorial storefront

Complete Payload + WorkOS + commercetools + Algolia development workspace. Web uses port 3038, API 3039 and customer-registration admin 3040. Payload's independent native editor is Web `/cms`; Docker PostgreSQL uses 5458. The CMS-only workspace remains available separately.

From the source checkout, start Docker and run the following for a fresh installation.

```sh
pnpm --filter create-next-hydra compose storefront-payload
pnpm --filter create-next-hydra compose storefront-payload --check
pnpm --dir workspaces/storefront-payload --filter cli cli cms provision --local --port 5458 --url http://localhost:3038
```

Provisioning requires a fresh database, empty media storage and fresh migration state. Use `cms data setup` for subsequent profile edits. The starter imports six entries per locale, four images, navigation and an announcement. Reusable local provider settings may be merged into the private application `.env` files, preserving generated Payload secrets and database values. This does not change remote authentication callback allowlists. Commerce uses the existing shared storefront, checkout, API and admin implementations.

Search needs real Algolia bootstrap credentials for `search provision`, followed by its generated runtime and Content write settings in Web. Use an isolated index prefix, then `cms search reindex` for the initial backfill. Use `cms data setup --revalidate` for imports into a running site. Custom external writes need an authenticated `POST /api/revalidate` and `cms search index` after commit. Use **Retry failed** or `cms search index` for failed records. See the provider README for details.

The current composition selects B2B purchasing, custom checkout, standalone administration and the Storefront API explicitly. It uses the shared Commerce core, provider and purchasing packages from main. Optional Payload Search owns its runtime projection, transactional index tracker, administrator dashboard, scoped Algolia writer and maintenance CLI. The separate [Brands storefront](../storefront-payload-brands/README.md) supports Commerce on dedicated hosts. Brands excludes Search and the Storefront API.

When sharing an existing demo catalog, use its runtime credentials in Web and API. Only run `commerce data setup` for a fresh catalog. The homepage places an unfiltered Product Collection between the hero and featured guides. If the block is empty, check the Commerce environment, catalog and active Store before reimporting CMS content.

With the service credentials in place, run `pnpm --dir workspaces/storefront-payload --filter web dev:app --port 3038`. Open [the editor](http://localhost:3038/cms) with the generated administrator credentials. Test publication and locale-specific withdrawal under **Tools → Search indexing** and check the results at `/search`. See the [provider guide](../../packages/cms-payload/README.md#optional-commerce-and-search) for commands and key permissions.

The demo uses the same B2B recipes, Stores and eight locales as the Drupal and Contentstack storefronts. The Store determines the assortment and price channel. The storefront mapping sets the currency for each Store and locale.

| Store           | Locales                            | Currency |
| --------------- | ---------------------------------- | -------- |
| `default-store` | `en-US`                            | USD      |
| `de-fr-uk`      | `en-GB`                            | GBP      |
| `de-fr-uk`      | `fr-FR`, `de-DE`                   | EUR      |
| `default-store` | `es-ES`, `it-IT`, `pt-PT`, `nl-NL` | EUR      |

Sharing a commercetools project does not require sharing another CMS’s Algolia Content index. Use a dedicated search namespace for the Payload deployment and keep its writer scoped to that namespace.
