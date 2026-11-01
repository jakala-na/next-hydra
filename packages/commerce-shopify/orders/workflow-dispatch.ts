import { getHookByToken, start } from "workflow/api";
import { HookNotFoundError } from "workflow/errors";

import { orderLifecycleToken, orderLifecycleWorkflow } from "./workflow";

export interface OrderWorkflowEngine {
  readonly find: (token: string) => Promise<void>;
  readonly start: (orderId: string) => Promise<void>;
  readonly isMissingHook: (error: Error) => boolean;
}
/** Acknowledge an active SDK run, or durably start one. The workflow owns continuation. */
export const orderEventDispatcher =
  (engine: OrderWorkflowEngine) => async (orderId: string) => {
    try {
      await engine.find(orderLifecycleToken(orderId));
    } catch (error) {
      if (!(error instanceof Error) || !engine.isMissingHook(error)) {
        throw error;
      }
      await engine.start(orderId);
    }
  };
export const dispatchOrderEvent = orderEventDispatcher({
  find: async (token) => {
    await getHookByToken(token);
  },
  isMissingHook: (error) => error instanceof HookNotFoundError,
  start: async (id) => {
    await start(orderLifecycleWorkflow, [id]);
  },
});
