import { makeRegistrationBrowserClient } from "@repo/company-registration/http/browser-client";
import { describe, expect, it, vi } from "vitest";

import { endpoint, environment, makeTransport } from "./testing/forward-to";

describe("Merchant Center registration transport", () => {
  it("sends a shared typed list request through the gateway with signed-permission claims requested", async () => {
    const network = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ items: [] }));
    const client = makeRegistrationBrowserClient(
      endpoint,
      makeTransport(network)
    );
    const result = await client.list({
      limit: 20,
      status: "awaiting_approval",
    });
    expect(result.items).toStrictEqual([]);
    expect(network).toHaveBeenCalledOnce();
    const [input, options] = network.mock.calls[0] ?? [];
    expect(input).toBe(`${environment.mcApiUrl}/proxy/forward-to`);
    const headers = new Headers(options?.headers);
    expect(headers.get("X-Forward-To")).toContain(
      `${endpoint}/api/admin/registrations?`
    );
    expect(Object.fromEntries(headers)).toMatchObject({
      authorization: "Bearer test-merchant-session",
      "x-forward-to-claims": "permissions",
      "x-project-key": "demo-project",
    });
  });

  it("preserves an uncertain decision outcome when the transport fails", async () => {
    const network = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("connection lost"));
    const client = makeRegistrationBrowserClient(
      endpoint,
      makeTransport(network)
    );
    await expect(
      client.decide({ decision: "approved", registrationId: "r-1" })
    ).rejects.toMatchObject({ uncertain: true });
    expect(network).toHaveBeenCalledOnce();
  });
});
