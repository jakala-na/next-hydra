import { describe, expect, it, vi } from "vitest";

import { deliveryCandidates, withPendingContent } from "./delivery-context";

describe("Payload request delivery", () => {
  it("delivers nested writes once after a partial failure", async () => {
    const flush = vi.fn<(ids: readonly number[]) => void>();
    const failure = new Error("second write failed");
    await expect(
      withPendingContent(async () => {
        deliveryCandidates.getStore()?.add(7);
        await withPendingContent(async () => {
          await Promise.resolve();
          deliveryCandidates.getStore()?.add(7);
          deliveryCandidates.getStore()?.add(9);
        }, flush);
        expect(flush).not.toHaveBeenCalled();
        throw failure;
      }, flush)
    ).rejects.toBe(failure);
    expect(flush).toHaveBeenCalledExactlyOnceWith([7, 9]);
  });

  it("isolates concurrent requests and skips empty batches", async () => {
    const flush = vi.fn<(ids: readonly number[]) => void>();
    await Promise.all(
      [1, 2, undefined].map(async (id) => {
        await withPendingContent(async () => {
          await Promise.resolve();
          if (id !== undefined) {
            deliveryCandidates.getStore()?.add(id);
          }
        }, flush);
      })
    );
    expect(flush).toHaveBeenCalledTimes(2);
    expect(flush).toHaveBeenCalledWith([1]);
    expect(flush).toHaveBeenCalledWith([2]);
  });
});
