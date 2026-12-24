import { describe, expect, it } from "vitest";

import { runContentDeliveries } from "./content-delivery";

describe("Committed content delivery retries", () => {
  it("completes cache delivery and other connectors when search fails", async () => {
    const steps: string[] = [];
    const failures: unknown[] = [];
    const unavailable = new Error("Provider unavailable");
    await expect(
      runContentDeliveries({
        deliveries: [
          async () => {
            steps.push("failed search");
            return await Promise.reject(unavailable);
          },
          async () => {
            steps.push("other connector");
            return await Promise.resolve({ drained: 3, remaining: false });
          },
        ],
        expireCache: async () => {
          steps.push("cache");
          return await Promise.resolve({ drained: 1, remaining: false });
        },
        reportFailure: (failure) => {
          failures.push(failure.cause);
        },
      })
    ).resolves.toEqual({
      drained: 1,
      remaining: true,
      search: [
        {
          drained: 0,
          error: "Content search delivery failed",
          remaining: true,
        },
        { drained: 3, remaining: false },
      ],
    });
    expect(steps).toEqual(["cache", "failed search", "other connector"]);
    expect(failures).toEqual([unavailable]);
  });

  it("keeps pending cache events visible after search succeeds", async () => {
    await expect(
      runContentDeliveries({
        deliveries: [
          async () => await Promise.resolve({ drained: 3, remaining: false }),
        ],
        expireCache: async () =>
          await Promise.resolve({ drained: 100, remaining: true }),
        reportFailure: () => undefined,
      })
    ).resolves.toEqual({
      drained: 100,
      remaining: true,
      search: [{ drained: 3, remaining: false }],
    });
  });
});
