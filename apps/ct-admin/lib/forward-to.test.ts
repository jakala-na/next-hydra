import { describe, expect, it, vi } from "vitest";

import { resolveConfiguration } from "./config";
import { merchantCenterForwardFetch } from "./forward-to";
import {
  endpoint,
  makeAuthentication,
  makeTransport,
} from "./testing/forward-to";

describe("Merchant Center gateway transport", () => {
  it("uses the same selected team for forwarded API requests", async () => {
    const environment = resolveConfiguration(
      {
        applicationId: "registered-app",
        cloudIdentifier: "gcp-us",
        developmentTeamId: "support-team",
        entryPointUriPath: "admin",
        oAuthScopes: { manage: [], view: ["view_products"] },
      },
      "http://localhost:3001"
    );
    const network = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
    const transport = merchantCenterForwardFetch({
      authentication: makeAuthentication(environment),
      endpoint,
      environment,
      fetcher: network,
      projectKey: "demo-project",
    });

    await transport(`${endpoint}/api/admin/registrations`);

    expect(
      Object.fromEntries(new Headers(network.mock.calls[0]?.[1]?.headers))
    ).toMatchObject({
      authorization: "Bearer test-merchant-session",
      "x-application-id": "__local:admin",
      "x-team-id": "support-team",
    });
  });

  it("keeps the merchant session and does not replay an unauthorized forwarded command", async () => {
    const network = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({}, { status: 401 }));
    const authentication = makeAuthentication();
    const response = await makeTransport(
      network,
      "registrations",
      authentication
    )(`${endpoint}/api/admin/registrations/r-1/approve`, {
      body: JSON.stringify({ reason: "Reviewed" }),
      method: "POST",
    });
    expect(response.status).toBe(401);
    expect(network).toHaveBeenCalledOnce();
    expect(authentication.token("demo-project")).toBe("test-merchant-session");
  });

  it("keeps the staff token out of storefront submissions", async () => {
    const network = vi.fn<typeof fetch>();
    await expect(
      makeTransport(network)(`${endpoint}/api/storefront/registrations`, {
        method: "POST",
      })
    ).rejects.toThrow("outside");
    expect(network).not.toHaveBeenCalled();
  });

  it("refuses another destination before forwarding credentials", async () => {
    const network = vi.fn<typeof fetch>();
    await expect(
      makeTransport(network)(
        "https://other.example.com/api/admin/registrations"
      )
    ).rejects.toThrow("outside");
    expect(network).not.toHaveBeenCalled();
  });

  it("keeps registration requests outside an impersonation connection", async () => {
    const network = vi.fn<typeof fetch>();
    const transport = makeTransport(network, "impersonation");
    await expect(
      transport(`${endpoint}/api/admin/registrations`)
    ).rejects.toThrow("outside");
    expect(network).not.toHaveBeenCalled();
  });
});
