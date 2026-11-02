import { describe, expect, it } from "@effect/vitest";
import { DateTime, Effect, Layer, Logger, Option } from "effect";
import { TestClock } from "effect/testing";

import { OrderId } from "../../domain/order-identity";
import {
  OrderLifecycleFailure,
  OrderWorkflowRunId,
} from "../../domain/order-lifecycle";
import type {
  OrderLifecycleCheckpoint,
  OrderWorkflowAttempt,
} from "../../domain/order-lifecycle";
import { OrderAccessLinks } from "../../services/order-access-links";
import {
  OrderEmails,
  OrderLifecycleRecords,
  OrderProcessing,
} from "../../services/order-processing";
import type { VersionedOrderLifecycle } from "../../services/order-processing";
import { CommerceLocale } from "../../store";
import { advanceOrderWorkflow, failOrderWorkflow } from "./workflow-execution";

const id = OrderId.make("opaque-order");
const attempt: OrderWorkflowAttempt = {
  attempt: 1,
  runId: OrderWorkflowRunId.make("run-one"),
  startedAt: DateTime.makeUnsafe(0),
  stepId: "step-one",
};
const fixture = () => {
  let stored: VersionedOrderLifecycle | undefined;
  let revision = 0;
  let failure: OrderLifecycleFailure | undefined;
  let fulfilled = false;
  let defect = false;
  let storageFails = false;
  let terminalWriteFails = false;
  let cancelled = false;
  let managed = true;
  let reads = 0;
  const logs: ReturnType<typeof Logger.formatStructured.log>[] = [];
  const logger = Logger.make((options) => {
    logs.push(Logger.formatStructured.log(options));
  });
  const layer = Layer.mergeAll(
    Layer.succeed(OrderAccessLinks, {
      issue: () => Effect.die(new Error("No recipient in this fixture")),
      verify: () => Effect.succeed(Option.none()),
    }),
    Logger.layer([logger]),
    Layer.succeed(OrderLifecycleRecords, {
      get: () => Effect.sync(() => Option.fromNullishOr(stored)),
      save: (_id, checkpoint: OrderLifecycleCheckpoint, current) =>
        Effect.gen(function* () {
          if (
            terminalWriteFails &&
            (checkpoint.workflow?.status === "completed" ||
              checkpoint.workflow?.status === "cancelled" ||
              checkpoint.workflow?.status === "ignored")
          ) {
            terminalWriteFails = false;
            return yield* new OrderLifecycleFailure({
              message: "Terminal execution status unavailable",
              orderId: id,
              reason: "unavailable",
            });
          }
          if (
            storageFails ||
            Option.getOrUndefined(current)?.revision !== stored?.revision
          ) {
            return yield* new OrderLifecycleFailure({
              message: "Checkpoint unavailable",
              orderId: id,
              reason: "unavailable",
            });
          }
          revision += 1;
          stored = { checkpoint, revision: String(revision) };
        }),
    }),
    Layer.succeed(OrderProcessing, {
      close: () => Effect.void,
      read: () =>
        Effect.gen(function* () {
          reads += 1;
          if (defect) {
            return yield* Effect.die(new Error("private unexpected payload"));
          }
          if (failure) {
            return yield* failure;
          }
          return {
            cancelled,
            fullyShipped: fulfilled,
            managed,
            notice: {
              fulfillments: [],
              id,
              lineItems: [],
              locale: CommerceLocale.make("en-US"),
              purchasingMode: "b2c" as const,
              total: { amount: "10", currencyCode: "USD" },
            },
            paymentSettled: fulfilled,
          };
        }),
    }),
    Layer.succeed(OrderEmails, {
      send: () => Effect.succeed("skipped" as const),
    })
  );
  return {
    checkpoint: () => stored?.checkpoint,
    defect: () => {
      defect = true;
    },
    fail: (value: OrderLifecycleFailure | undefined) => {
      failure = value;
    },
    failStorage: () => {
      storageFails = true;
    },
    failTerminalWrite: () => {
      terminalWriteFails = true;
    },
    fulfilled: () => {
      fulfilled = true;
    },
    layer,
    logs,
    reads: () => reads,
    terminate: (stage: "completed" | "cancelled" | "ignored") => {
      fulfilled = stage === "completed";
      cancelled = stage === "cancelled";
      managed = stage !== "ignored";
    },
  };
};

describe("order workflow execution records", () => {
  for (const stage of ["completed", "cancelled", "ignored"] as const) {
    it.effect(
      `finishes recording ${stage} after a transient metadata failure`,
      () => {
        const f = fixture();
        f.terminate(stage);
        f.failTerminalWrite();
        return Effect.gen(function* () {
          yield* advanceOrderWorkflow(id, attempt).pipe(Effect.flip);
          expect(f.checkpoint()).toMatchObject({
            stage,
            workflow: { runId: attempt.runId, status: "running" },
          });
          yield* TestClock.adjust("30 seconds");
          expect(
            yield* advanceOrderWorkflow(id, { ...attempt, attempt: 2 })
          ).toBe(stage);
          expect(f.checkpoint()?.workflow).toMatchObject({
            runId: attempt.runId,
            startedAt: attempt.startedAt,
            status: stage,
          });
          expect(f.reads()).toBe(1);
        }).pipe(Effect.provide(f.layer));
      }
    );
  }

  it.effect(
    "correlates the order and SDK run through waiting and completion with stable start time",
    () => {
      const f = fixture();
      return Effect.gen(function* () {
        yield* advanceOrderWorkflow(id, attempt);
        const waiting = f.checkpoint()?.workflow;
        yield* TestClock.adjust("5 minutes");
        f.fulfilled();
        yield* advanceOrderWorkflow(id, { ...attempt, stepId: "step-two" });
        const completed = f.checkpoint()?.workflow;
        expect({
          completed: completed?.status,
          elapsed:
            completed &&
            waiting &&
            DateTime.toEpochMillis(completed.updatedAt) -
              DateTime.toEpochMillis(waiting.updatedAt),
          run: completed?.runId,
          startedAt:
            completed &&
            waiting &&
            DateTime.toEpochMillis(completed.startedAt) ===
              DateTime.toEpochMillis(waiting.startedAt),
          waiting: waiting?.status,
        }).toEqual({
          completed: "completed",
          elapsed: 300_000,
          run: attempt.runId,
          startedAt: true,
          waiting: "waiting",
        });
      }).pipe(Effect.provide(f.layer));
    }
  );

  it.effect(
    "records an attempt failure, then records terminal failure after the workflow exits",
    () => {
      const f = fixture();
      f.fail(
        new OrderLifecycleFailure({
          cause: {
            code: "UpstreamUnavailable",
            request: { authorization: "private-token" },
            statusCode: 503,
          },
          message: "Order read unavailable",
          orderId: id,
          reason: "unavailable",
        })
      );
      return Effect.gen(function* () {
        yield* advanceOrderWorkflow(id, attempt).pipe(Effect.flip);
        const pending = f.checkpoint()?.workflow;
        yield* TestClock.adjust("30 seconds");
        yield* failOrderWorkflow(id, {
          ...attempt,
          stepId: "failure-record-step",
        });
        expect(pending?.status).toBe("running");
        expect(f.checkpoint()?.workflow).toMatchObject({
          lastFailure: {
            attempt: 1,
            causeCode: "UpstreamUnavailable",
            causeStatus: 503,
            message: "Order read unavailable",
            operation: "order.read",
            reason: "unavailable",
            stepId: "step-one",
          },
          runId: attempt.runId,
          status: "failed",
        });
        expect(
          f.logs.some(
            (entry) =>
              entry.annotations["workflow.runId"] === attempt.runId &&
              entry.annotations["order.id"] === id &&
              entry.annotations["workflow.stepId"] === "step-one" &&
              entry.annotations["workflow.attempt"] === 1
          )
        ).toBeTruthy();
        expect(
          JSON.stringify({ checkpoint: f.checkpoint(), logs: f.logs })
        ).not.toContain("private-token");
      }).pipe(Effect.provide(f.layer));
    }
  );

  it.effect(
    "recovers a transient attempt without recording a failed execution",
    () => {
      const f = fixture();
      f.fail(
        new OrderLifecycleFailure({
          message: "Temporary provider failure",
          orderId: id,
          reason: "unavailable",
        })
      );
      return Effect.gen(function* () {
        yield* advanceOrderWorkflow(id, attempt).pipe(Effect.flip);
        f.fail(undefined);
        yield* advanceOrderWorkflow(id, { ...attempt, attempt: 2 });
        expect(f.checkpoint()?.workflow).toMatchObject({
          lastFailure: { attempt: 1 },
          runId: attempt.runId,
          status: "waiting",
        });
      }).pipe(Effect.provide(f.layer));
    }
  );

  it.effect(
    "prevents an earlier run's terminal failure from replacing a new run",
    () => {
      const f = fixture();
      const next = { ...attempt, runId: OrderWorkflowRunId.make("run-two") };
      return Effect.gen(function* () {
        yield* advanceOrderWorkflow(id, attempt);
        yield* failOrderWorkflow(id, attempt);
        yield* advanceOrderWorkflow(id, next);
        const error = yield* failOrderWorkflow(id, attempt).pipe(Effect.flip);
        expect(error.reason).toBe("conflict");
        expect(f.checkpoint()?.workflow).toMatchObject({
          runId: next.runId,
          status: "waiting",
        });
        expect(f.checkpoint()?.workflow?.lastFailure).toBeUndefined();
      }).pipe(Effect.provide(f.layer));
    }
  );

  it.effect("records unexpected defects with safe failure details", () => {
    const f = fixture();
    f.defect();
    return Effect.gen(function* () {
      yield* advanceOrderWorkflow(id, attempt).pipe(Effect.exit);
      yield* failOrderWorkflow(id, attempt);
      expect(f.checkpoint()?.workflow).toMatchObject({
        lastFailure: { name: "UnexpectedFailure", reason: "unexpected" },
        status: "failed",
      });
      expect(JSON.stringify(f.checkpoint())).not.toContain(
        "private unexpected payload"
      );
    }).pipe(Effect.provide(f.layer));
  });

  it.effect(
    "rejects attempts from a run older than the recorded SDK run",
    () => {
      const f = fixture();
      const next = {
        ...attempt,
        runId: OrderWorkflowRunId.make("run-two"),
        startedAt: DateTime.makeUnsafe(1000),
      };
      return Effect.gen(function* () {
        yield* advanceOrderWorkflow(id, next);
        const error = yield* advanceOrderWorkflow(id, attempt).pipe(
          Effect.flip
        );
        expect(error.reason).toBe("conflict");
        expect(f.checkpoint()?.workflow).toMatchObject({
          runId: next.runId,
          status: "waiting",
        });
      }).pipe(Effect.provide(f.layer));
    }
  );

  it.effect(
    "can record a failed run when initialization could not create its checkpoint",
    () => {
      const f = fixture();
      return Effect.gen(function* () {
        yield* failOrderWorkflow(id, attempt);
        expect(f.checkpoint()?.workflow).toMatchObject({
          lastFailure: { operation: "workflow.execute" },
          runId: attempt.runId,
          status: "failed",
        });
      }).pipe(Effect.provide(f.layer));
    }
  );

  it.effect(
    "preserves the processing failure when recording that attempt also fails",
    () => {
      const f = fixture();
      return Effect.gen(function* () {
        yield* advanceOrderWorkflow(id, attempt);
        f.failStorage();
        const error = yield* advanceOrderWorkflow(id, attempt).pipe(
          Effect.flip
        );
        expect(error.message).toBe("Checkpoint unavailable");
        expect(JSON.stringify(f.logs)).toContain(
          "Could not persist order workflow attempt failure"
        );
      }).pipe(Effect.provide(f.layer));
    }
  );
  it.effect(
    "keeps a completed Order's workflow metadata stable on duplicate creation deliveries",
    () => {
      const f = fixture();
      f.fulfilled();
      return Effect.gen(function* () {
        yield* advanceOrderWorkflow(id, attempt);
        const completed = f.checkpoint();
        const stage = yield* advanceOrderWorkflow(id, {
          ...attempt,
          runId: OrderWorkflowRunId.make("duplicate-run"),
        });
        expect(stage).toBe("completed");
        expect(f.checkpoint()).toBe(completed);
      }).pipe(Effect.provide(f.layer));
    }
  );
});
