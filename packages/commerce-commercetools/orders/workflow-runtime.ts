import "server-only";
import { OrderId } from "@repo/commerce-core/domain/order-identity";
import {
  OrderLifecycleFailure,
  OrderWorkflowAttempt,
} from "@repo/commerce-core/domain/order-lifecycle";
import { orderAccessLinksLayer } from "@repo/commerce-core/lib/orders/access-links";
import {
  advanceOrderWorkflow,
  failOrderWorkflow,
} from "@repo/commerce-core/lib/orders/workflow-execution";
import { orderEmailsLayer } from "@repo/commerce-core/orders/emails";
import { layerResendEmailProvider } from "@repo/email/resend-provider";
import { Cause, Effect, Layer, ManagedRuntime, Schema } from "effect";
import { FatalError, RetryableError } from "workflow";

import { commercetoolsRestClientLayer } from "../client/layers";
import { orderLifecycleRecordsLayer } from "./lifecycle-records";
import { orderProcessingLayer } from "./processing";

const processing = orderProcessingLayer.pipe(
  Layer.provide(commercetoolsRestClientLayer)
);

const records = orderLifecycleRecordsLayer.pipe(
  Layer.provide(commercetoolsRestClientLayer)
);
const recordsRuntime = ManagedRuntime.make(records);
const runtime = ManagedRuntime.make(
  Layer.mergeAll(
    processing,
    records,
    orderAccessLinksLayer,
    orderEmailsLayer.pipe(Layer.provide(layerResendEmailProvider))
  )
);
const runStep = async <A, R, E>(
  stepRuntime: ManagedRuntime.ManagedRuntime<R, E>,
  id: string,
  attempt: OrderWorkflowAttempt,
  program: Effect.Effect<A, OrderLifecycleFailure, R>
) => {
  const annotations = {
    "commerce.provider": "commercetools",
    "order.id": id,
    "workflow.attempt": attempt.attempt,
    "workflow.runId": attempt.runId,
    "workflow.stepId": attempt.stepId,
  };
  const result = await stepRuntime
    .runPromise(
      program.pipe(
        Effect.annotateLogs(annotations),
        Effect.matchCause({
          onFailure: (cause) => ({
            error: Cause.squash(cause),
            ok: false as const,
          }),
          onSuccess: (value) => ({ ok: true as const, value }),
        })
      )
    )
    .catch(async () => {
      await Effect.runPromise(
        Effect.logError(
          "Order workflow runtime could not execute the SDK step"
        ).pipe(Effect.annotateLogs(annotations))
      );
      throw new RetryableError(
        "Order workflow runtime unavailable; inspect the SDK run",
        { retryAfter: "30s" }
      );
    });
  if (result.ok) {
    return result.value;
  }
  const error = Schema.is(OrderLifecycleFailure)(result.error)
    ? result.error
    : undefined;
  await Effect.runPromise(
    Effect.logError("Order workflow SDK step rejected", {
      message: error?.message ?? "Unexpected order workflow failure",
      operation: error?.operation ?? "workflow.execute",
      reason: error?.reason ?? "unexpected",
    }).pipe(Effect.annotateLogs(annotations))
  );
  if (
    error?.reason === "configuration" ||
    error?.reason === "invalidData" ||
    error === undefined
  ) {
    throw new FatalError(
      error?.message ?? "Unexpected order workflow failure; inspect the SDK run"
    );
  }
  throw new RetryableError(error.message, { retryAfter: "30s" });
};
export const advanceOrder = async (
  id: string,
  input: typeof OrderWorkflowAttempt.Encoded
) => {
  const attempt = Schema.decodeSync(OrderWorkflowAttempt)(input);
  return await runStep(
    runtime,
    id,
    attempt,
    advanceOrderWorkflow(OrderId.make(id), attempt)
  );
};

export const recordFailedOrder = async (
  id: string,
  input: typeof OrderWorkflowAttempt.Encoded
) => {
  const attempt = Schema.decodeSync(OrderWorkflowAttempt)(input);
  await runStep(
    recordsRuntime,
    id,
    attempt,
    failOrderWorkflow(OrderId.make(id), attempt)
  );
};
