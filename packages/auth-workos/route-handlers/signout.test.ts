import { describe, expect, it } from "vitest";

import { createSignOutHandlers } from "./signout-handlers";

describe("WorkOS storefront sign-out preparation", () => {
  it("preserves native sign-out when no commerce preparation is installed", async () => {
    const calls: (string | undefined)[] = [];
    const routes = createSignOutHandlers(undefined, async (options) => {
      calls.push(options?.returnTo);
      await Promise.resolve();
    });
    await expect(routes.GET()).resolves.toBeUndefined();
    expect(calls).toEqual([undefined]);
  });

  it("does not mutate authentication when the sign-out page is prefetched", async () => {
    const calls: string[] = [];
    const routes = createSignOutHandlers(
      async () => {
        calls.push("prepare");
        return await Promise.resolve(
          "https://store.example/account/logout/continue"
        );
      },
      async () => {
        calls.push("workos");
        await Promise.resolve();
      }
    );
    const response = await routes.GET();
    if (!response) {
      throw new Error("Missing sign-out confirmation");
    }
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    await expect(response.text()).resolves.toContain('method="post"');
    expect(calls).toEqual([]);
  });

  it("captures Shopify logout before ending WorkOS and uses the fixed continuation", async () => {
    const order: string[] = [];
    const destinations: string[] = [];
    const routes = createSignOutHandlers(
      async () => {
        order.push("shopify");
        return await Promise.resolve(
          "https://store.example/account/logout/continue"
        );
      },
      async (options) => {
        order.push("workos");
        destinations.push(options?.returnTo ?? "");
        await Promise.resolve();
      }
    );
    await routes.POST(
      new Request("https://store.example/api/auth/signout", { method: "POST" })
    );
    expect(order).toEqual(["shopify", "workos"]);
    expect(destinations).toEqual([
      "https://store.example/account/logout/continue",
    ]);
  });

  it("does not end WorkOS when commerce preparation rejects the request", async () => {
    const calls: string[] = [];
    const routes = createSignOutHandlers(
      async () => await Promise.reject(new Error("Invalid origin")),
      async () => {
        calls.push("workos");
        await Promise.resolve();
      }
    );
    await expect(
      routes.POST(
        new Request("https://store.example/api/auth/signout", {
          method: "POST",
        })
      )
    ).rejects.toThrow("Invalid origin");
    expect(calls).toEqual([]);
  });
});
