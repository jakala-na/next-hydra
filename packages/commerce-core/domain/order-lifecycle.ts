import { Schema } from "effect";

import { CommerceLocale, StoreKey } from "../store";
import { CustomerDetails } from "./customer";
import { OrderLineItem, OrderMoney, OrderFulfillment } from "./order-history";
import { OrderId, OrderNumber } from "./order-identity";

/** Recorded purchase data for background notifications, without a shopper session. */
export const OrderNotice = Schema.Struct({
  detailUrl: Schema.optional(
    Schema.Redacted(Schema.NonEmptyString, { label: "orderAccessUrl" })
  ),
  fulfillments: Schema.Array(OrderFulfillment),
  id: OrderId,
  lineItems: Schema.Array(OrderLineItem),
  locale: CommerceLocale,
  number: Schema.optional(OrderNumber),
  purchasingMode: Schema.Literals(["b2c", "b2b"]),
  recipient: Schema.optional(CustomerDetails.fields.email),
  storeKey: Schema.optional(StoreKey),
  total: OrderMoney,
});
export type OrderNotice = typeof OrderNotice.Type;

export const OrderLifecycleSnapshot = Schema.Struct({
  cancelled: Schema.Boolean,
  fullyShipped: Schema.Boolean,
  managed: Schema.Boolean,
  notice: OrderNotice,
  paymentSettled: Schema.Boolean,
});
export type OrderLifecycleSnapshot = typeof OrderLifecycleSnapshot.Type;

export const OrderLifecycleStage = Schema.Literals([
  "processing",
  "awaitingFulfillment",
  "awaitingPayment",
  "completed",
  "cancelled",
  "ignored",
]);
export type OrderLifecycleStage = typeof OrderLifecycleStage.Type;

export const OrderWorkflowRunId = Schema.NonEmptyString.pipe(
  Schema.brand("OrderWorkflowRunId")
);
export type OrderWorkflowRunId = typeof OrderWorkflowRunId.Type;

export const OrderWorkflowFailure = Schema.Struct({
  attempt: Schema.Int,
  causeCode: Schema.optional(Schema.Union([Schema.String, Schema.Finite])),
  causeStatus: Schema.optional(Schema.Finite),
  message: Schema.String,
  name: Schema.NonEmptyString,
  occurredAt: Schema.DateTimeUtcFromString,
  operation: Schema.NonEmptyString,
  reason: Schema.Literals([
    "unavailable",
    "configuration",
    "invalidData",
    "conflict",
    "unexpected",
  ]),
  stepId: Schema.NonEmptyString,
});
export type OrderWorkflowFailure = typeof OrderWorkflowFailure.Type;

/** Execution status is separate from the native Order's business state. */
export const OrderWorkflowExecution = Schema.Struct({
  lastFailure: Schema.optional(OrderWorkflowFailure),
  runId: OrderWorkflowRunId,
  startedAt: Schema.DateTimeUtcFromString,
  status: Schema.Literals([
    "running",
    "waiting",
    "completed",
    "cancelled",
    "ignored",
    "failed",
  ]),
  updatedAt: Schema.DateTimeUtcFromString,
});
export type OrderWorkflowExecution = typeof OrderWorkflowExecution.Type;

/** Supplied by the Workflow SDK adapter for the current step attempt. */
export const OrderWorkflowAttempt = Schema.Struct({
  attempt: Schema.Int,
  runId: OrderWorkflowRunId,
  startedAt: Schema.DateTimeUtcFromString,
  stepId: Schema.NonEmptyString,
});
export type OrderWorkflowAttempt = typeof OrderWorkflowAttempt.Type;

const notification = Schema.Struct({
  notice: OrderNotice,
  preparedAt: Schema.DateTimeUtcFromString,
  status: Schema.Literals(["pending", "sent", "skipped"]),
});
/** Pending notification data is persisted before delivery so retries send the same content. */
export const OrderLifecycleCheckpoint = Schema.Struct({
  created: Schema.optional(notification),
  shipped: Schema.optional(notification),
  stage: OrderLifecycleStage,
  workflow: Schema.optional(OrderWorkflowExecution),
});
export type OrderLifecycleCheckpoint = typeof OrderLifecycleCheckpoint.Type;

export class OrderLifecycleFailure extends Schema.TaggedError<OrderLifecycleFailure>()(
  "OrderLifecycleFailure",
  {
    cause: Schema.optional(Schema.Defect()),
    message: Schema.String,
    operation: Schema.optional(Schema.NonEmptyString),
    orderId: OrderId,
    reason: Schema.Literals([
      "unavailable",
      "configuration",
      "invalidData",
      "conflict",
    ]),
  }
) {}
