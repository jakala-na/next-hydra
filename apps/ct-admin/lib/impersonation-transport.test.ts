import { AuthUserId } from "@repo/auth-contract/access-token";
import { makeImpersonationBrowserClient } from "@repo/auth-contract/impersonation-browser-client";
import { describe, expect, it, vi } from "vitest";

import { endpoint, makeTransport } from "./testing/forward-to";

describe("Merchant Center impersonation transport", () => {
  it("uses the shared impersonation decoder and forwards an authenticated lookup", async () => {
    const network = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ users: [] }));
    const transport = makeTransport(network, "impersonation");
    const client = makeImpersonationBrowserClient(
      `${endpoint}/impersonation`,
      transport
    );
    await expect(client.find("customer-1")).resolves.toStrictEqual([]);
    const [, options] = network.mock.calls[0] ?? [];
    expect(new Headers(options?.headers).get("X-Forward-To")).toContain(
      "/impersonation/users?"
    );
  });

  it("forwards the decoded launch command as JSON without a streaming upload", async () => {
    const network = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        mode: "direct",
        url: "https://identity.example.test/one-use",
      })
    );
    const transport = makeTransport(network, "impersonation");
    const client = makeImpersonationBrowserClient(
      `${endpoint}/impersonation`,
      transport
    );
    await expect(
      client.launch({
        userId: AuthUserId.make("customer-1"),
        reason: "Support",
      })
    ).resolves.toMatchObject({ mode: "direct" });
    const [, options] = network.mock.calls[0] ?? [];
    expect(options?.body).toBe(
      JSON.stringify({ userId: "customer-1", reason: "Support" })
    );
  });

  it("does not retry uncertain issuance", async () => {
    const network = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("Connection lost"));
    const transport = makeTransport(network, "impersonation");
    const client = makeImpersonationBrowserClient(
      `${endpoint}/impersonation`,
      transport
    );
    await expect(
      client.launch({
        reason: "Support",
        userId: AuthUserId.make("customer-1"),
      })
    ).rejects.toMatchObject({ reason: "outcomeUnknown" });
    expect(network).toHaveBeenCalledOnce();
  });
});
