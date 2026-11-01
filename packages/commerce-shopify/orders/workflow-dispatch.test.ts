import { describe, expect, it } from "vitest";

import { orderEventDispatcher } from "./workflow-dispatch";

const fixture = (failure?: Error) => {
  const calls: string[] = [];
  const missing = new Error("No hook");
  const dispatch = orderEventDispatcher({
    find: async (token) => {
      calls.push(token);
      if (failure) {
        throw failure;
      }
      await Promise.resolve();
    },
    isMissingHook: (error) => error === missing,
    start: async (id) => {
      calls.push(`start:${id}`);
      await Promise.resolve();
    },
  });
  return { calls, dispatch, missing };
};
describe("order event dispatch", () => {
  it("acknowledges an active SDK workflow", async () => {
    const f = fixture();
    await f.dispatch("one");
    expect(f.calls).toEqual(["order-lifecycle:one"]);
  });

  it("starts a workflow when no active hook exists", async () => {
    const calls: string[] = [];
    const missing = new Error("No hook");
    const dispatch = orderEventDispatcher({
      find: async () => {
        await Promise.resolve();
        throw missing;
      },
      isMissingHook: (error) => error === missing,
      start: async (id) => {
        calls.push(id);
        await Promise.resolve();
      },
    });
    await dispatch("one");
    expect(calls).toEqual(["one"]);
  });

  it("propagates an uncertain engine failure without starting another run", async () => {
    const f = fixture(new Error("Engine unavailable"));
    await expect(f.dispatch("one")).rejects.toThrow("Engine unavailable");
    expect(f.calls).toEqual(["order-lifecycle:one"]);
  });
});
