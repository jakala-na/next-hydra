import { DateTime, Effect, Option } from "effect";

import { EmailOrderAccess } from "../../domain/order-access";
import type { OrderId } from "../../domain/order-identity";
import type { OrderLifecycleCheckpoint } from "../../domain/order-lifecycle";
import { OrderLifecycleFailure } from "../../domain/order-lifecycle";
import { OrderAccessLinks } from "../../services/order-access-links";
import {
  OrderEmails,
  OrderLifecycleRecords,
  OrderProcessing,
} from "../../services/order-processing";

const atOperation = (operation: string) => (error: OrderLifecycleFailure) =>
  new OrderLifecycleFailure({
    cause: error.cause,
    message: error.message,
    operation,
    orderId: error.orderId,
    reason: error.reason,
  });

/** A retryable unit of work; durable waiting belongs to the workflow engine. */
export const processOrder = Effect.fn("OrderLifecycle.advance")(function* (
  id: OrderId
) {
  const orders = yield* OrderProcessing;
  const records = yield* OrderLifecycleRecords;
  const emails = yield* OrderEmails;
  let stored = yield* records
    .get(id)
    .pipe(Effect.mapError(atOperation("checkpoint.read")));
  let checkpoint: OrderLifecycleCheckpoint = Option.isSome(stored)
    ? stored.value.checkpoint
    : { stage: "processing" };
  if (
    checkpoint.stage === "completed" ||
    checkpoint.stage === "cancelled" ||
    checkpoint.stage === "ignored"
  ) {
    return checkpoint.stage;
  }
  const snapshot = yield* orders
    .read(id)
    .pipe(Effect.mapError(atOperation("order.read")));
  const save = (next: OrderLifecycleCheckpoint) =>
    records.save(id, next, stored).pipe(
      Effect.mapError(atOperation("checkpoint.save")),
      Effect.tap(() =>
        records.get(id).pipe(
          Effect.mapError(atOperation("checkpoint.read")),
          Effect.tap((value) =>
            Effect.sync(() => {
              stored = value;
              checkpoint = next;
            })
          )
        )
      )
    );
  if (!snapshot.managed) {
    yield* save({ ...checkpoint, stage: "ignored" });
    return "ignored" as const;
  }
  if (snapshot.cancelled) {
    yield* save({ ...checkpoint, stage: "cancelled" });
    return "cancelled" as const;
  }
  for (const kind of ["created", "shipped"] as const) {
    if (kind === "shipped" && !snapshot.fullyShipped) {
      continue;
    }
    if (!checkpoint[kind]) {
      let { notice } = snapshot;
      if (
        notice.purchasingMode === "b2c" &&
        notice.recipient &&
        notice.storeKey
      ) {
        const links = yield* OrderAccessLinks;
        const detailUrl = yield* links
          .issue(
            new EmailOrderAccess({
              orderId: id,
              recipient: notice.recipient,
              storeKey: notice.storeKey,
            }),
            notice.locale
          )
          .pipe(
            Effect.mapError(
              (cause) =>
                new OrderLifecycleFailure({
                  cause,
                  message: "Order email access link could not be prepared",
                  operation: "order.link.issue",
                  orderId: id,
                  reason:
                    cause.reason === "configuration"
                      ? "configuration"
                      : "unavailable",
                })
            )
          );
        notice = { ...notice, detailUrl };
      }
      yield* save({
        ...checkpoint,
        [kind]: {
          notice,
          preparedAt: yield* DateTime.now,
          status: "pending",
        },
      });
    }
    const pending = checkpoint[kind];
    if (pending?.status === "pending") {
      const now = yield* DateTime.now;
      // Stop before Resend's 24-hour deduplication window expires on an uncertain send.
      if (
        DateTime.toEpochMillis(now) -
          DateTime.toEpochMillis(pending.preparedAt) >=
        23 * 60 * 60 * 1000
      ) {
        return yield* new OrderLifecycleFailure({
          message:
            "Reconcile the pending order email before retrying outside the delivery deduplication window",
          operation: `order.email.${kind}`,
          orderId: id,
          reason: "configuration",
        });
      }
      const status = yield* emails
        .send(kind, pending.notice, `order-${kind}:${encodeURIComponent(id)}`)
        .pipe(Effect.mapError(atOperation(`order.email.${kind}`)));
      yield* save({ ...checkpoint, [kind]: { ...pending, status } });
    }
  }
  if (snapshot.fullyShipped && snapshot.paymentSettled) {
    yield* orders.close(id).pipe(Effect.mapError(atOperation("order.close")));
    yield* save({ ...checkpoint, stage: "completed" });
    return "completed" as const;
  }
  const stage = snapshot.fullyShipped
    ? "awaitingPayment"
    : "awaitingFulfillment";
  if (checkpoint.stage !== stage) {
    yield* save({ ...checkpoint, stage });
  }
  return stage;
});
