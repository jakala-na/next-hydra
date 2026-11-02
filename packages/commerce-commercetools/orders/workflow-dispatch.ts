import { resumeHook, start } from "workflow/api";
import { HookNotFoundError } from "workflow/errors";

import { orderLifecycleToken, orderLifecycleWorkflow } from "./workflow";

export interface OrderWorkflowEngine {
  readonly resume: (token: string) => Promise<void>;
  readonly start: (orderId: string) => Promise<void>;
  readonly isMissingHook: (error: Error) => boolean;
}
/** Deliver a durable wakeup, or start a run that registers its hook before reading current native state. */
export const orderEventDispatcher =
  (engine: OrderWorkflowEngine) => async (orderId: string) => {
    try {
      await engine.resume(orderLifecycleToken(orderId));
    } catch (error) {
      if (!(error instanceof Error) || !engine.isMissingHook(error)) {
        throw error;
      }
      await engine.start(orderId);
    }
  };
export const dispatchOrderEvent = orderEventDispatcher({
  resume: async (token) => {
    await resumeHook(token, { changed: true });
  },
  isMissingHook: (error) => error instanceof HookNotFoundError,
  start: async (id) => {
    await start(orderLifecycleWorkflow, [id]);
  },
});
