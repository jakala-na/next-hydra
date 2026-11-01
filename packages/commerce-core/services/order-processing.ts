import { Context } from "effect";
import type { Effect, Option } from "effect";

import type { OrderId } from "../domain/order-identity";
import type {
  OrderLifecycleCheckpoint,
  OrderLifecycleFailure,
  OrderLifecycleSnapshot,
  OrderNotice,
} from "../domain/order-lifecycle";

/** Privileged background operations. Never exposed as a shopper-facing query service. */
export class OrderProcessing extends Context.Service<
  OrderProcessing,
  {
    /** Read lifecycle facts, reconciling recorded card settlement with native Order state when needed. */
    readonly read: (
      id: OrderId
    ) => Effect.Effect<OrderLifecycleSnapshot, OrderLifecycleFailure>;
    /** Recheck native fulfillment and settlement before closing; a changed order must remain open. */
    readonly close: (id: OrderId) => Effect.Effect<void, OrderLifecycleFailure>;
  }
>()("@repo/commerce-core/OrderProcessing") {}

export interface VersionedOrderLifecycle {
  readonly checkpoint: OrderLifecycleCheckpoint;
  readonly revision: string;
}
export class OrderLifecycleRecords extends Context.Service<
  OrderLifecycleRecords,
  {
    readonly get: (
      id: OrderId
    ) => Effect.Effect<
      Option.Option<VersionedOrderLifecycle>,
      OrderLifecycleFailure
    >;
    readonly save: (
      id: OrderId,
      checkpoint: OrderLifecycleCheckpoint,
      current: Option.Option<VersionedOrderLifecycle>
    ) => Effect.Effect<void, OrderLifecycleFailure>;
  }
>()("@repo/commerce-core/OrderLifecycleRecords") {}

export class OrderEmails extends Context.Service<
  OrderEmails,
  {
    readonly send: (
      kind: "created" | "shipped",
      notice: OrderNotice,
      idempotencyKey: string
    ) => Effect.Effect<"sent" | "skipped", OrderLifecycleFailure>;
  }
>()("@repo/commerce-core/OrderEmails") {}
