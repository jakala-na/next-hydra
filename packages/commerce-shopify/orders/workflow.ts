/* oxlint-disable no-await-in-loop -- Workflow SDK persists each sequential step and durable sleep. */
import {
  createHook,
  getStepMetadata,
  getWorkflowMetadata,
  sleep,
} from "workflow";

import { advanceOrder, recordFailedOrder } from "./workflow-runtime";

export const orderLifecycleToken = (id: string) => `order-lifecycle:${id}`;
async function advanceOrderStep(id: string) {
  "use step";
  const step = getStepMetadata();
  const run = getWorkflowMetadata();
  return await advanceOrder(id, {
    attempt: step.attempt,
    runId: run.workflowRunId,
    startedAt: run.workflowStartedAt.toISOString(),
    stepId: step.stepId,
  });
}
advanceOrderStep.maxRetries = 10;

async function recordFailedOrderStep(id: string) {
  "use step";
  const step = getStepMetadata();
  const run = getWorkflowMetadata();
  await recordFailedOrder(id, {
    attempt: step.attempt,
    runId: run.workflowRunId,
    startedAt: run.workflowStartedAt.toISOString(),
    stepId: step.stepId,
  });
}
recordFailedOrderStep.maxRetries = 3;

export async function orderLifecycleWorkflow(id: string) {
  "use workflow";
  // The SDK hook claims one active run per order; it does not control waiting.
  const hook = createHook({ token: orderLifecycleToken(id) });
  let ownsOrder = false;
  try {
    const conflict = await hook.getConflict();
    if (conflict) {
      return { orderId: id, stage: "alreadyRunning" };
    }
    ownsOrder = true;
    for (;;) {
      const stage = await advanceOrderStep(id);
      if (
        stage === "completed" ||
        stage === "cancelled" ||
        stage === "ignored"
      ) {
        return { orderId: id, stage };
      }
      await sleep("5 minutes");
    }
  } catch (error) {
    if (ownsOrder) {
      try {
        await recordFailedOrderStep(id);
      } catch {
        // oxlint-disable-next-line no-console -- The workflow sandbox must report failure of its final SDK diagnostic step.
        console.error("Could not persist terminal order workflow failure", {
          orderId: id,
          workflowRunId: getWorkflowMetadata().workflowRunId,
        });
      }
    }
    throw error;
  } finally {
    hook.dispose();
  }
}
