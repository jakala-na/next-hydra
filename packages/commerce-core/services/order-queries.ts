import { Context } from "effect";
import type { Effect, Option } from "effect";

import type { AuthenticatedCommercePrincipal } from "../domain/commerce-request-context";
import type {
  FindOrderDetailInput,
  ListOrdersInput,
  OrderDetail,
  OrderPage,
  OrderQueryFailure,
} from "../domain/order-history";

/**
 * Reads historical Orders for explicit query selections and a verified principal.
 *
 * B2C excludes company purchases, including those placed by the same Customer.
 * B2B includes only the selected Business Unit, after domain permission checks.
 * Hosts resolve and authorize the principal before calling this seam; submitted
 * customer IDs never establish authority. Provider Layers capture clients, not
 * request identity or selectors. Adapters enforce resource scope and the explicit
 * Store selection on every read. Locale affects presentation only; it never
 * selects a Store or converts historical currency. Unsupported Store filtering
 * fails explicitly rather than returning an unfiltered result.
 * SingleStore filters recorded Store of origin. Orders without attribution can
 * appear in AllStores within the authorized buyer scope, never in SingleStore.
 */
export class OrderQueries extends Context.Service<
  OrderQueries,
  {
    /** Newest created first. No exact total or native query syntax is promised. */
    readonly list: (
      principal: AuthenticatedCommercePrincipal,
      input: ListOrdersInput
    ) => Effect.Effect<OrderPage, OrderQueryFailure>;
    /** Missing and out-of-scope IDs both return None; lack of read permission fails. */
    readonly findById: (
      principal: AuthenticatedCommercePrincipal,
      input: FindOrderDetailInput
    ) => Effect.Effect<Option.Option<OrderDetail>, OrderQueryFailure>;
  }
>()("@repo/commerce-core/OrderQueries") {}
