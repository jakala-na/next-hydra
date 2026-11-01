# Store attribution

Product behavior for order history.

## Context

A Store is our named selling context. Provider concepts do not map to it one-to-one: commercetools has native Stores, while Shopify Markets combine regional and company audience conditions with catalogs, currency and other customizations. A company pricing Market is not the identity of the storefront where an order originated. Hosted checkout can also change regional pricing when the shipping destination changes.

Order history must support an explicit single-Store filter or all Stores independently of the current presentation locale. Reconstructing a Store from an order's currency, address, current Market membership or company pricing group would change historical attribution when configuration changes.

## Decision

Use the existing opaque `StoreKey` as recorded attribution. A Cart receives its Store at creation. Its Order retains that Store of origin even if checkout changes the shipping country, currency or applicable pricing. Moving to another Store resolves a Cart in that Store; it does not relabel an existing Cart or Order.

Provider adapters preserve native evidence of attribution. commercetools uses the Cart and Order's native `store.key`. Shopify writes the verified Store key to the Cart's `commerce.store_key` metafield. Provisioning creates a matching Order definition with `cartToOrderCopyable` and `adminFilterable` enabled. Shopify copies the value when the Order is created; no webhook is needed for this fact.

Current Cart reads require attribution matching their selected Store. Order history permits missing attribution for orders placed outside the composed storefront. Such orders may appear in `AllStores`, within the verified buyer's authorized scope, but cannot match `SingleStore`. Malformed attribution is a data failure, not an invitation to infer a value.

Store selection is a filter, not authorization. Every order read also enforces customer or selected Business Unit ownership and the relevant domain permission. Company Pricing Groups remain separate from Store attribution. Final selling region is a separate observation if a future requirement needs it.

## Consequences

Single-Store history means purchases originating in that Store, rather than all purchases ultimately delivered to its countries. The Store key remains readable even if its current selling configuration changes. Provisioning is required before Shopify checkout tests to enable native copying; existing orders are not backfilled by guessing.

Shopify attribution metadata is written by the server using the resolved Store. It is never accepted as a client claim of access. The cart credential remains private and the storefront has no public mutation for changing Store attribution.

Reference: [Shopify cart-to-order metafield copying](https://shopify.dev/docs/apps/build/metafields/use-metafield-capabilities#cart-to-order-copyable).
