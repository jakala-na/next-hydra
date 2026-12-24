import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { waitForHook } from "@workflow/vitest";
import { Schema } from "effect";
import { expect, it } from "vitest";
import { getHookByToken, getRun } from "workflow/api";

import type { OrderLifecycleState } from "../../domain/order-lifecycle";
import {
  orderPaymentToken,
  orderWorkflowAdmissionWindow,
  orderWorkflowToken,
} from "../../domain/order-lifecycle";
import { orderWorkflowDispatcher } from "../workflow-events";
import { orderWorkflowFixture, readState, StateFile } from "./workflow-fixture";

const dispatch = orderWorkflowDispatcher(orderWorkflowFixture, readState);
const encodeState = Schema.encodeSync(StateFile);

const fixture = async (overrides: Partial<typeof StateFile.Type>) => {
  const directory = await mkdtemp(path.join(tmpdir(), "order-workflow-"));
  const id = path.join(directory, "order.json");
  let state = {
    cancelled: false,
    closed: false,
    createdAt: new Date().toISOString(),
    deferredPayment: false,
    failEmailSends: false,
    fullyShipped: false,
    managed: true,
    paymentSettled: false,
    settleImmediately: true,
    ...overrides,
  };
  await writeFile(id, encodeState(state));
  return {
    clean: async () => {
      await rm(directory, { recursive: true });
    },
    id,
    trace: async () => await readFile(`${id}.trace`, "utf-8"),
    update: async (changes: Partial<OrderLifecycleState>) => {
      state = { ...state, ...changes };
      // Replace the file whole: a running step may be reading it.
      await writeFile(`${id}.next`, encodeState(state));
      await rename(`${id}.next`, id);
    },
  };
};

it("admits one immediate order, buffers fulfillment, and retries close alone", async () => {
  const f = await fixture({});
  try {
    await Promise.all([dispatch(f.id, "created"), dispatch(f.id, "created")]);
    const hook = await getHookByToken(orderWorkflowToken(f.id));
    await f.update({ fullyShipped: true });
    await dispatch(f.id, "fulfillment");
    await expect(getRun(hook.runId).returnValue).resolves.toEqual({
      orderId: f.id,
      stage: "completed",
    });
    await dispatch(f.id, "created");
    const retained = await getHookByToken(orderWorkflowToken(f.id));
    expect(retained.runId).toBe(hook.runId);
    expect(await f.trace()).toBe(
      "confirmation\nsettle\nshipment\nclose\nclose\n"
    );
  } finally {
    await f.clean();
  }
});

it("completes an order shipped after its payment settles", async () => {
  const f = await fixture({});
  try {
    await dispatch(f.id, "created");
    const hook = await getHookByToken(orderWorkflowToken(f.id));
    await expect
      .poll(f.trace, { timeout: 10_000 })
      .toBe("confirmation\nsettle\n");
    await f.update({ fullyShipped: true });
    await dispatch(f.id, "fulfillment");
    await expect(getRun(hook.runId).returnValue).resolves.toEqual({
      orderId: f.id,
      stage: "completed",
    });
    expect(await f.trace()).toBe(
      "confirmation\nsettle\nshipment\nclose\nclose\n"
    );
  } finally {
    await f.clean();
  }
});

it("waits for the creation event, then waits for deferred payment after shipment", async () => {
  const f = await fixture({ deferredPayment: true });
  try {
    await expect(dispatch(f.id, "payment")).resolves.toBe("waitingForStart");
    await dispatch(f.id, "created");
    const hook = await getHookByToken(orderWorkflowToken(f.id));
    const run = getRun(hook.runId);
    await f.update({ fullyShipped: true });
    await dispatch(f.id, "fulfillment");
    await waitForHook(run, { token: orderPaymentToken(f.id) });
    await f.update({ paymentSettled: true });
    await dispatch(f.id, "payment");
    await expect(run.returnValue).resolves.toEqual({
      orderId: f.id,
      stage: "completed",
    });
    expect(await f.trace()).toBe("confirmation\nshipment\nclose\nclose\n");
  } finally {
    await f.clean();
  }
});

it("reconciles payment and closes an order after both email sends exhaust their retries", async () => {
  const f = await fixture({ failEmailSends: true, fullyShipped: true });
  try {
    await dispatch(f.id, "created");
    const hook = await getHookByToken(orderWorkflowToken(f.id));
    await expect(getRun(hook.runId).returnValue).resolves.toEqual({
      orderId: f.id,
      stage: "completed",
    });
    expect(await f.trace()).toBe(
      "confirmation\nconfirmation\nsettle\nshipment\nshipment\nclose\nclose\n"
    );
  } finally {
    await f.clean();
  }
});

it("reads deferred settlement recorded before the payment hook opens", async () => {
  const f = await fixture({ deferredPayment: true });
  try {
    await dispatch(f.id, "created");
    const hook = await getHookByToken(orderWorkflowToken(f.id));
    await f.update({ paymentSettled: true });
    await expect(dispatch(f.id, "payment")).resolves.toBeUndefined();
    await f.update({ fullyShipped: true });
    await dispatch(f.id, "fulfillment");
    await expect(getRun(hook.runId).returnValue).resolves.toEqual({
      orderId: f.id,
      stage: "completed",
    });
  } finally {
    await f.clean();
  }
});

it.each(["payment", "orderChanged"] as const)(
  "reconciles a pending immediate payment after a %s signal",
  async (signal) => {
    const f = await fixture({ fullyShipped: true, settleImmediately: false });
    try {
      await dispatch(f.id, "created");
      const hook = await getHookByToken(orderWorkflowToken(f.id));
      const run = getRun(hook.runId);

      await waitForHook(run, { token: orderPaymentToken(f.id) });
      await expect
        .poll(f.trace, { timeout: 10_000 })
        .toBe("confirmation\nsettle\n");
      await f.update({ paymentSettled: true });
      await dispatch(f.id, signal);

      await expect(run.returnValue).resolves.toEqual({
        orderId: f.id,
        stage: "completed",
      });
      expect(await f.trace()).toBe(
        "confirmation\nsettle\nsettle\nshipment\nclose\nclose\n"
      );
    } finally {
      await f.clean();
    }
  }
);

it("acknowledges updates outside the admission window", async () => {
  const f = await fixture({
    createdAt: new Date(
      Date.now() - orderWorkflowAdmissionWindow - 1000
    ).toISOString(),
  });
  try {
    await dispatch(f.id, "created");
    await expect(dispatch(f.id, "payment")).resolves.toBeUndefined();
    await expect(getHookByToken(orderWorkflowToken(f.id))).rejects.toThrow();
  } finally {
    await f.clean();
  }
});
