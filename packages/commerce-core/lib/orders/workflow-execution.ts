import { Cause, DateTime, Effect, Option, Schema } from "effect";

import type { OrderId } from "../../domain/order-identity";
import { OrderLifecycleFailure } from "../../domain/order-lifecycle";
import type {
  OrderWorkflowAttempt,
  OrderWorkflowExecution,
  OrderWorkflowFailure,
} from "../../domain/order-lifecycle";
import { OrderLifecycleRecords } from "../../services/order-processing";
import { processOrder } from "./process-order";

const NativeFailure = Schema.Struct({
  code: Schema.optional(Schema.Union([Schema.String, Schema.Finite])),
  statusCode: Schema.optional(Schema.Finite),
});

const logContext = (id: OrderId, attempt: OrderWorkflowAttempt) => ({
  "order.id": id,
  "workflow.attempt": attempt.attempt,
  "workflow.runId": attempt.runId,
  "workflow.stepId": attempt.stepId,
});

const updateExecution = Effect.fn("OrderWorkflow.updateExecution")(function* (
  id: OrderId,
  attempt: OrderWorkflowAttempt,
  update: (
    current: OrderWorkflowExecution | undefined,
    now: DateTime.Utc
  ) => OrderWorkflowExecution,
  begin: boolean
) {
  const records = yield* OrderLifecycleRecords;
  const stored = yield* records.get(id);
  const checkpoint = Option.isSome(stored)
    ? stored.value.checkpoint
    : { stage: "processing" as const };
  if (
    !begin &&
    checkpoint.workflow !== undefined &&
    checkpoint.workflow.runId !== attempt.runId
  ) {
    return yield* new OrderLifecycleFailure({
      message: "Order workflow execution belongs to another SDK run",
      operation: "workflow.recordExecution",
      orderId: id,
      reason: "conflict",
    });
  }
  if (
    begin &&
    checkpoint.workflow !== undefined &&
    checkpoint.workflow.runId !== attempt.runId &&
    DateTime.toEpochMillis(checkpoint.workflow.startedAt) >
      DateTime.toEpochMillis(attempt.startedAt)
  ) {
    return yield* new OrderLifecycleFailure({
      message: "An earlier SDK run cannot replace the current order workflow",
      operation: "workflow.recordExecution",
      orderId: id,
      reason: "conflict",
    });
  }
  const now = yield* DateTime.now;
  yield* records.save(
    id,
    { ...checkpoint, workflow: update(checkpoint.workflow, now) },
    stored
  );
});

const recordExecutionStatus = (
  id: OrderId,
  attempt: OrderWorkflowAttempt,
  status: OrderWorkflowExecution["status"]
) =>
  updateExecution(
    id,
    attempt,
    (current, now) => ({
      ...current,
      runId: attempt.runId,
      startedAt: current?.startedAt ?? attempt.startedAt,
      status,
      updatedAt: now,
    }),
    false
  );

const recordAttemptFailure = (
  id: OrderId,
  attempt: OrderWorkflowAttempt,
  cause: Cause.Cause<OrderLifecycleFailure>
) =>
  Effect.gen(function* () {
    const error = Cause.squash(cause);
    const known = Schema.is(OrderLifecycleFailure)(error) ? error : undefined;
    const native = Option.getOrUndefined(
      Schema.decodeUnknownOption(NativeFailure)(known?.cause)
    );
    const failure: OrderWorkflowFailure = {
      attempt: attempt.attempt,
      causeCode: native?.code,
      causeStatus: native?.statusCode,
      message: known?.message ?? "Unexpected order workflow step failure",
      name: known?._tag ?? "UnexpectedFailure",
      occurredAt: yield* DateTime.now,
      operation: known?.operation ?? "workflow.recordExecution",
      reason: known?.reason ?? "unexpected",
      stepId: attempt.stepId,
    };
    yield* Effect.logError("Order workflow step failed", failure).pipe(
      Effect.annotateLogs(logContext(id, attempt))
    );
    yield* updateExecution(
      id,
      attempt,
      (current, now) => ({
        ...current,
        lastFailure: failure,
        runId: attempt.runId,
        startedAt: current?.startedAt ?? attempt.startedAt,
        status: "running",
        updatedAt: now,
      }),
      false
    ).pipe(
      Effect.catchCause(() =>
        Effect.logError(
          "Could not persist order workflow attempt failure"
        ).pipe(Effect.annotateLogs(logContext(id, attempt)))
      )
    );
    return yield* Effect.failCause(cause);
  });

/** Each SDK attempt records its context. SDK retries and hook waits remain outside this program. */
export const advanceOrderWorkflow = Effect.fn("OrderWorkflow.advance")(
  (id: OrderId, attempt: OrderWorkflowAttempt) =>
    Effect.gen(function* () {
      const records = yield* OrderLifecycleRecords;
      const stored = yield* records.get(id);
      if (Option.isSome(stored)) {
        const { stage, workflow } = stored.value.checkpoint;
        if (
          stage === "completed" ||
          stage === "cancelled" ||
          stage === "ignored"
        ) {
          if (workflow?.runId === attempt.runId && workflow.status !== stage) {
            yield* recordExecutionStatus(id, attempt, stage);
          }
          return stage;
        }
      }
      yield* updateExecution(
        id,
        attempt,
        (current, now) => ({
          lastFailure:
            current?.runId === attempt.runId ? current.lastFailure : undefined,
          runId: attempt.runId,
          startedAt:
            current?.runId === attempt.runId
              ? current.startedAt
              : attempt.startedAt,
          status: "running",
          updatedAt: now,
        }),
        true
      );
      const stage = yield* processOrder(id);
      yield* recordExecutionStatus(
        id,
        attempt,
        stage === "awaitingFulfillment" || stage === "awaitingPayment"
          ? "waiting"
          : stage
      );
      return stage;
    }).pipe(
      Effect.catchCause((cause) => recordAttemptFailure(id, attempt, cause))
    )
);

/** Called by a separate SDK step only after the workflow catches an exhausted/fatal failure. */
export const failOrderWorkflow = Effect.fn("OrderWorkflow.fail")(function* (
  id: OrderId,
  attempt: OrderWorkflowAttempt
) {
  yield* updateExecution(
    id,
    attempt,
    (current, now) => ({
      ...current,
      lastFailure: current?.lastFailure ?? {
        attempt: attempt.attempt,
        message: "Order workflow execution failed; inspect the SDK run",
        name: "WorkflowFailure",
        occurredAt: now,
        operation: "workflow.execute",
        reason: "unexpected",
        stepId: attempt.stepId,
      },
      runId: attempt.runId,
      startedAt: current?.startedAt ?? attempt.startedAt,
      status: "failed",
      updatedAt: now,
    }),
    false
  );
  yield* Effect.logError("Order workflow failed after SDK retries").pipe(
    Effect.annotateLogs(logContext(id, attempt))
  );
});
