# Shopping lists

The optional `commerce-shopping-lists` add-on installs one authorized `ShoppingLists` service in the storefront's application runtime. Its recipes select native commercetools Shopping Lists or the provider-neutral Postgres adapter for Shopify, then compose the B2C or B2B authorization Layer over that implementation. Select an explicit B2C/B2B purchasing recipe. Screens and HTTP endpoints call the same service directly.

Shopify B2C also requires the existing `commerce-shopify-customer-accounts` add-on, which supplies authenticated purchasing (and its existing Shopify Plus/identity-provider setup). A guest-only Shopify composition is rejected when selecting customer lists. Shopify B2B already supplies authenticated company purchasing.

Lists retain an explicit Store, localized name/description, opaque revision and opaque line identities. Customer lists belong to the verified Customer. Business Unit lists preserve both the selected Business Unit and their associated Customer, allowing own/other permissions. Business Unit membership alone does not grant shopping-list actions. Prices are not stored; product display and cart additions must use current buyer-context catalog/cart capabilities.

Call `ShoppingLists` from `@repo/commerce-core/services/shopping-lists`, passing the verified buyer principal and explicit Store in every operation. Authentication resolves that principal at the entry boundary; the service does not read `CommerceContext` or capture a current shopper. Recipes select `@repo/commerce-b2c/shopping-lists/layer` or `@repo/commerce-b2b/shopping-lists/layer`. Each Layer captures its underlying implementation; B2B additionally captures the permission adapter and checks the acting user and selected Business Unit on each call. The application runtime exposes the decorated service, preserving its other capabilities. Storage Layers are composition inputs, not alternative application entry points. Pagination is newest-created first, with a keyset cursor and no offset scans. `get` returns None for missing/out-of-scope IDs. Mutations require the revision read by the caller and fail with `conflict` when stale. Reads and writes are combined in one service.

`AddItem` increments an existing matching variant quantity. `SetQuantity` and `RemoveItem` identify a saved line. New item drafts require only an exact opaque `VariantId` and positive integer quantity; the adapter supplies saved line identity and time. Names and descriptions are maps of language tags to text. `SetName`/`SetDescription` change one language, preserving the others. A null description value removes that language. No automatic translation is performed.

The native adapter requires `view_shopping_lists` and `manage_shopping_lists`. B2B requests use the acting Associate and selected Business Unit endpoints, so native My/Others permissions also apply. Provision those permissions on the native Associate Roles. Application permission definitions remain in Commerce B2B and are contributed only to the storefront manifest by the add-on; Admin has no list grants. List creation associates the acting Customer. The first slice manages exact saved variants and product lines; text lines, per-line custom fields, anonymous lists and ownership reassignment are not exposed. The native 250-product-line limit returns `limitExceeded`. Native retention follows the Project shopping-list configuration; configure it deliberately. Provider integration audit fields are not represented as auth-user identity.

The SQL recipe installs only when selected (Shopify selects it through this add-on). Set server-only `DATABASE_URL` and optionally `DATABASE_POOL_SIZE`, then run:

```sh
pnpm --filter @repo/db migrate
```

Tables, codecs, migrations and generation snapshots belong to Commerce Core. The shared `db` package owns the pool, Drizzle dependencies and migration execution. To generate future SQL from canonical source:

```sh
pnpm --filter @repo/db generate \
  --schemas-directory ../commerce-core/shopping-lists/postgres \
  --name describe-change commerce-shopping-lists
```

Add generated SQL/snapshots and their shared execution target to the SQL recipe. Runtime never creates tables or runs migrations. Postgres mutations use one transaction and a conditional revision update; line changes roll back with the header. Test with `TEST_DATABASE_URL` against an isolated schema. No commerce credentials or recovery records are stored in these tables.
