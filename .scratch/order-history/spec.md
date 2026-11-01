# Order history: shared read contracts

Status: implemented provider reads and account listing/detail pages. HTTP order endpoints and live sandbox verification follow separately.

Store attribution is now implemented for Shopify carts and provisioning. See [Store attribution](store-attribution.md). Both providers supply listing/detail adapters and package-owned account pages.

## Decisions for this slice

- Commerce Core owns order listing/detail schemas and the `OrderQueries` Effect capability. No new package.
- B2C history contains the authenticated Customer's personal purchases, excluding their company purchases.
- B2B history contains purchases for the selected Business Unit, including other buyers when the domain read permission allows it. No parent/sibling traversal or company-wide ID enumeration.
- History explicitly selects one Store or all Stores on every query. Each order keeps its recorded presentation currency. Locale controls presentation independently; it never implicitly selects a Store or converts amounts.
- Order reading does not require a Cart, application Payment Reference, our custom order-number convention, or the ability to place an Order.
- The current `Orders` custom-checkout placement/recovery interface continues unchanged. Its opaque identity schemas move to `domain/order-identity.ts`, shared with history.

## Interface

```ts
class OrderQueries extends Context.Service<OrderQueries, {
  list: (principal: AuthenticatedCommercePrincipal, input: ListOrdersInput) =>
    Effect.Effect<OrderPage, OrderQueryFailure>
  findById: (principal: AuthenticatedCommercePrincipal, input: FindOrderDetailInput) =>
    Effect.Effect<Option.Option<OrderDetail>, OrderQueryFailure>
}>()('@repo/commerce-core/OrderQueries') {}
```

`ListOrdersInput` requires `locale`, `stores` and a bounded page size (1–100), with optional opaque continuation. `stores` is `{ _tag: "AllStores" }` or `{ _tag: "SingleStore", storeKey }`. `FindOrderDetailInput` requires the same explicit Store selection and locale plus the opaque Order ID. No omitted selector, implicit current Store or inferred all-Stores default. Newest creation date first. No exact total, page-number promise, native query syntax or arbitrary filters.

Provider Layers capture reusable clients, not request identity, locale or Store selectors. The caller passes the verified authenticated commerce principal and explicit query options to each method. UI/HTTP inputs never establish authoritative customer or company IDs: existing request resolution authenticates the caller and verifies company membership before the domain program calls this seam. A package-owned web entry adapter can resolve the active Store from locale and deliberately pass `SingleStore`; an API can independently request another authorized Store or `AllStores`. Domain queries have no dependency on that web default.

B2C/B2B domain programs authorize before invoking this capability. B2C authorizes the verified Customer reading their own purchases. B2B uses `company.orders.read`, owned by Commerce B2B and composed through the storefront permission manifest. Default company onboarding grants shared order reading to buyers and the complete company action set to administrators. No Admin realm or auth Organization is required. Company permission checks are wired before provider access. Provider adapters must independently constrain every native read to the verified resource scope.

An inaccessible detail ID is indistinguishable from a missing ID (`Option.none`). Missing authentication or permission for the whole operation fails explicitly. Native failures, configuration/access gaps, invalid cursors and invalid data never become empty history. An opaque cursor is not authority: validate its principal/Store-selection/sort binding and reapply ownership checks on every page. Empty filtered pages may retain a continuation.

## Read schemas

| Schema | Meaning |
| --- | --- |
| `OrderSummary` | Opaque ID, optional native display number and recorded Store key, creation date, personal/company ownership kind, current recorded total and independent statuses. |
| `OrderDetail` | Summary plus full recorded line items, addresses, accounting observations, fulfillment/tracking, PO reference and last modification date. |
| `OrderLineItem` | Recorded name, ordered/current quantities and optional historical prices, SKU, image and Product/Variant references. Custom/deleted merchandise is valid. |
| `OrderMoney` | Exact signed decimal **string in major currency units**, with currency on every amount. Preserves Shopify Decimal values and CT high-precision money without floating-point multiplication or assuming two decimal places. |
| `OrderAmount` | Money plus explicit tax treatment: included, excluded or unknown. |
| `OrderAmountBreakdown` | Optional subtotal, shipping, tax, discounts, original total, paid-before-refunds, refunded amount and outstanding balance. Missing is not zero. Current recorded total appears once, in `OrderSummary.total`. |
| `OrderStatus` | Independent cancellation, payment, fulfillment and delivery observations; unavailable facts use `unknown`. |
| `OrderAddress` | Historical, potentially partial address, with one full first address line and no street-number property. |
| `OrderPage` | Summary items and optional continuation, with no expensive/estimated exact-count contract. |

`OrderMoney` is a read-side representation, not a replacement of Cart/Checkout Money in this slice. Providers must use currency-aware exact conversion; CT cent/precise amounts require their native fraction digits. All customer-facing observations use the order's original presentment currency. Do not stamp Shopify's shop currency or the current Store currency onto amounts.

Timestamps use `Schema.DateTimeUtcFromString`: JSON encodes ISO timestamps; domain values are Effect UTC date-times. Summary creation date deliberately describes native resource creation, not an invented shared buyer-submission timestamp.

`total` is the current **recorded order amount**, reflecting edits/returns that the platform has applied to that order. It is not the net amount paid or a recomputed refund balance. `originalTotal` is populated only where the native source proves the original amount. Do not reconstruct history using today's catalog or assert `unitPrice * quantity == total`.

A fulfilled order is not necessarily delivered or paid. CT `CreditOwed` is not proof of a refund, CT `Confirmed` is not Shopify's inventory-reservation `confirmed`, and CT `ShipmentState.Partial` is not proof of Shopify-style partial fulfillment. Provider mappings must prove the normalized observation or return `unknown`. An optional labeled workflow state preserves a merchant's richer state without making native codes shared behavior.

Drafts are excluded from accepted-order history. Order editing, cancellation commands, returns, invoices, payment collection and webhook processing are outside this slice.

## Provider implementations

| Concern | commercetools | Shopify |
| --- | --- | --- |
| B2C list | Query verified `customerId` and exclude `businessUnit`; add the native Store predicate only for `SingleStore`. | Read verified Customer's orders, explicitly excluding company purchasing entities. Apply `SingleStore` only through recorded domain Store attribution. Verify native purchasing-entity query semantics before using filters; otherwise paginate/filter with continuation. |
| B2B list | Scope to exact Business Unit and apply the explicit Store selection. Associate endpoints enforce native `ViewMyOrders` and `ViewOthersOrders` separately; project endpoints are appropriate only when our application deliberately owns authorization. | Use native Admin `CompanyLocation.orders` when our application permissions govern shared company history; apply an explicit Store selection through recorded attribution. Customer Account API is an alternative when native role visibility matches the chosen policy. |
| Detail | Read ID then enforce the same principal and Store-selection policy as listing, or use the native scoped endpoint. | Read ID then enforce the same Customer/purchasing-entity/location and explicit Store-selection policy. Never expose a privileged Admin read directly. |
| Pagination | Keyset `(createdAt, id)` descending behind an opaque continuation; no unbounded offsets. | Native connection cursor behind a context-bound continuation. |
| Amounts | Preserve fraction digits; use `taxedPrice.totalGross` for known gross amounts, otherwise report actual tax basis. | Select `MoneyBag.presentmentMoney` consistently on Admin reads. Customer `Order.currencyCode` can be shop currency; each `MoneyV2` supplies its actual currency. |
| Current/original total | Current record is available; do not invent an immutable initial total after native edits. | Admin original and current money sets differ. Customer `totalPrice` can already reflect returned items. |
| Detail completeness | Include both `lineItems` and `customLineItems`, plus native recorded delivery data. | Exhaust nested line/fulfillment connections; do not truncate at the first 100/250 entries. |
| Configuration | Explicit read scopes and Associate/native permissions for the chosen read path. | `customer_read_orders` or Admin order scopes; full Admin history requires `read_all_orders`. A restricted history horizon must be an explicit configuration failure until a bounded-history contract exists. |

A Shopify domain Store must never be inferred from market, currency, source name or locale. `SingleStore` needs deliberate durable domain Store attribution on the cart/order. If an adapter cannot enforce the requested filter, it fails with a configuration error instead of silently returning all orders. Unattributed orders can appear in `AllStores` with no `storeKey`; they must not be guessed into a selected Store. Shopify's Admin CompanyLocation orders connection has no arbitrary `query` argument; generic `orders` has no documented `company_location_id` filter. Merchant fulfillment `location_id` is unrelated.

## Ownership and composition

- Core owns the schemas and capability contract, included with Commerce Core.
- B2C owns personal-history authorization/programs and account UI.
- B2B owns company-history authorization/programs and account UI.
- Providers own native list/detail adapters, mapping, cursor encoding and any server-only credentials.
- Recipes install the selected domain/provider integration and thin routes. History does not install custom checkout, Stripe, registration, the reviewer application or an Admin UI solely because an adapter uses an Admin API credential.
- Shared tests cross schema/capability seams using explicit domain fixtures. Provider tests live with their matching adapters; composition-selection tests remain in maintainer tooling.

## Verification for this slice

Schema checks cover explicit single/all-Store query choices independent of locale, exact currencies/precision, optional display references and historical merchandise, incomplete addresses, independent statuses and paginated summaries. Adapter seam tests verify customer/company isolation, recorded Store filtering, context-bound pagination and historical detail projection. Provider fixtures stay with their matching adapter, and shared UI tests use domain fixtures. Existing custom-checkout tests/typechecks verify identity extraction preserves those consumers.

The two provider adapters, company permission programs, Store selection, account navigation and listing/detail routes are implemented. Order pages use a context-only runtime binding, independently of the current Cart and Product Discovery. HTTP order endpoints and live checkout/order verification are not part of this slice.

B2C history, B2B history and the existing blended commercetools assembly install their matching route composition. Shopify authenticated B2C prepares its native customer session before reading history through an account-only OAuth handoff. Cart synchronization remains pending and is enforced when shopping requires it; account sign-in, refresh and identity recovery do not construct Cart or Product Discovery services. Guest-only Shopify has no account history route.

## Primary sources

- [commercetools Orders](https://docs.commercetools.com/api/projects/orders)
- [Associate Orders](https://docs.commercetools.com/api/projects/associate-orders)
- [Associate permissions](https://docs.commercetools.com/api/projects/associate-roles)
- [Pagination and sorting](https://docs.commercetools.com/api/general-concepts)
- [Native money types](https://docs.commercetools.com/api/types)
- [Shopify Customer Account Order](https://shopify.dev/docs/api/customer/2026-10/objects/Order)
- [Shopify Customer Account Customer](https://shopify.dev/docs/api/customer/2026-10/objects/Customer)
- [Shopify Admin CompanyLocation](https://shopify.dev/docs/api/admin-graphql/2026-10/objects/CompanyLocation)
- [Shopify Admin Order](https://shopify.dev/docs/api/admin-graphql/2026-10/objects/Order)
- [Shopify money bags](https://shopify.dev/docs/api/admin-graphql/2026-10/objects/MoneyBag)
- [Shopify access scopes](https://shopify.dev/docs/api/usage/access-scopes)
