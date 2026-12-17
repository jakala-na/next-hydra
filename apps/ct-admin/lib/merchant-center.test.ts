import {
  applicationPermissionKeys,
  permissionChecker,
} from "@repo/commerce-commercetools/merchant-center/permissions";
import { describe, expect, it, vi } from "vitest";

import { buildOidcScope, createAuthentication } from "./authentication";
import { createMerchantCenterClient } from "./client";
import { channelsQuery } from "./commerce-queries";
import { resolveConfiguration } from "./config";
import { applicationPath, projectKeyFromPath, safeReturnPath } from "./routing";

const memoryStorage = (): Storage => {
  const values = new Map<string, string>();
  return {
    clear: () => {
      values.clear();
    },
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
};
const configuration = {
  applicationId: "app-123",
  cloudIdentifier: "gcp-us",
  entryPointUriPath: "commerce-admin",
  oAuthScopes: { manage: [], view: ["view_products"] },
};
const environment = resolveConfiguration(
  configuration,
  "http://localhost:3001"
);
const base = "/demo-project/commerce-admin";
const successfulResponse = () =>
  Response.json({ data: { channels: { count: 0, results: [] } } });

describe("Merchant Center authenticated GraphQL", () => {
  it("sends the selected project and typed query through the gateway", async () => {
    const storage = memoryStorage();
    storage.setItem("sessionToken", "test-session");
    storage.setItem(
      "sessionScope",
      buildOidcScope(environment, "demo-project")
    );
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(successfulResponse());
    const { signal } = new AbortController();
    const client = createMerchantCenterClient({
      authentication: createAuthentication(environment, storage),
      environment,
      fetcher,
      projectKey: "demo-project",
    });
    await expect(
      client.query(channelsQuery, {}, { signal, target: "ctp" })
    ).resolves.toStrictEqual({ channels: { count: 0, results: [] } });
    const [url, init] = fetcher.mock.calls[0] ?? [];
    const headers = new Headers(init?.headers);
    expect({
      headers: Object.fromEntries(headers.entries()),
      url,
    }).toMatchObject({
      headers: {
        authorization: "Bearer test-session",
        "x-application-id": "__local:commerce-admin",
        "x-graphql-target": "ctp",
        "x-project-key": "demo-project",
      },
      url: "https://mc-api.us-central1.gcp.commercetools.com/graphql",
    });
    expect(init).toMatchObject({ credentials: "include", signal });
    expect(init?.body).toContain("AdministrationChannels");
  });

  it("uses Merchant Center cookies in production and ignores local bearer storage", async () => {
    const production = resolveConfiguration(
      { ...configuration, developmentTeamId: "local-only-team" },
      "https://mc.us-central1.gcp.commercetools.com"
    );
    const storage = memoryStorage();
    storage.setItem("sessionToken", "unrelated-development-session");
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(successfulResponse());
    const client = createMerchantCenterClient({
      authentication: createAuthentication(production, storage),
      environment: production,
      fetcher,
      projectKey: "demo-project",
    });
    await client.query(channelsQuery, {}, { target: "ctp" });
    const headers = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
    expect(headers.get("Authorization")).toBeNull();
    expect(headers.get("X-Application-ID")).toBe("app-123:commerce-admin");
    expect(headers.get("X-Team-Id")).toBeNull();
  });

  it("renews once on unauthorized and saves the returned development session", async () => {
    const storage = memoryStorage();
    storage.setItem("sessionToken", "expiring-session");
    storage.setItem(
      "sessionScope",
      buildOidcScope(environment, "demo-project")
    );
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(
        Response.json(
          { data: { channels: { count: 0, results: [] } } },
          { headers: { "x-refreshed-session-token": "renewed-session" } }
        )
      );
    const client = createMerchantCenterClient({
      authentication: createAuthentication(environment, storage),
      environment,
      fetcher,
      projectKey: "demo-project",
    });
    await client.query(channelsQuery, {}, { target: "ctp" });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      new Headers(fetcher.mock.calls[1]?.[1]?.headers).get("X-Force-Token")
    ).toBe("true");
    expect(storage.getItem("sessionToken")).toBe("renewed-session");
    expect(storage.getItem("sessionScope")).toBe(
      buildOidcScope(environment, "demo-project")
    );
  });

  it("uses the configured local team for GraphQL requests", async () => {
    const teamEnvironment = resolveConfiguration(
      { ...configuration, developmentTeamId: "support-team" },
      "http://localhost:3001"
    );
    const storage = memoryStorage();
    storage.setItem("sessionToken", "team-session");
    storage.setItem(
      "sessionScope",
      buildOidcScope(teamEnvironment, "demo-project")
    );
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(successfulResponse());
    const client = createMerchantCenterClient({
      authentication: createAuthentication(teamEnvironment, storage),
      environment: teamEnvironment,
      fetcher,
      projectKey: "demo-project",
    });

    await client.query(channelsQuery, {}, { target: "ctp" });

    expect(
      Object.fromEntries(new Headers(fetcher.mock.calls[0]?.[1]?.headers))
    ).toMatchObject({
      authorization: "Bearer team-session",
      "x-application-id": "__local:commerce-admin",
      "x-team-id": "support-team",
    });
  });

  it("stops after a rejected renewal and clears the invalid local session", async () => {
    const storage = memoryStorage();
    storage.setItem("sessionToken", "expired-session");
    storage.setItem(
      "sessionScope",
      buildOidcScope(environment, "demo-project")
    );
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 401 }));
    const client = createMerchantCenterClient({
      authentication: createAuthentication(environment, storage),
      environment,
      fetcher,
      projectKey: "demo-project",
    });
    await expect(
      client.query(channelsQuery, {}, { target: "ctp" })
    ).rejects.toMatchObject({ status: 401 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(storage.getItem("sessionToken")).toBeNull();
  });

  it("does not retry forbidden requests or accept partial GraphQL errors as success", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(
        Response.json({
          data: { channels: null },
          errors: [{ message: "Scope denied" }],
        })
      );
    const client = createMerchantCenterClient({
      authentication: createAuthentication(environment, memoryStorage()),
      environment,
      fetcher,
      projectKey: "demo-project",
    });
    await expect(
      client.query(channelsQuery, {}, { target: "ctp" })
    ).rejects.toMatchObject({ status: 403 });
    expect(fetcher).toHaveBeenCalledOnce();
    await expect(
      client.query(channelsQuery, {}, { target: "ctp" })
    ).rejects.toThrow("GraphQL error");
  });
});

describe("Merchant Center local sign-in", () => {
  const setup = (selectedEnvironment = environment) => {
    const storage = memoryStorage();
    const now = 1_800_000_000_000;
    const authentication = createAuthentication(
      selectedEnvironment,
      storage,
      () => now
    );
    const login = new URL(
      authentication.loginUrl("demo-project", `${base}/graphql`)
    );
    const state = login.searchParams.get("state");
    if (!state) {
      throw new Error("Missing sign-in state.");
    }
    const token = `header.${btoa(JSON.stringify({ exp: now / 1000 + 600, nonce: state }))}.signature`;
    return { authentication, login, now, state, storage, token };
  };

  it("requests official development identity scopes without collecting credentials", () => {
    const { login } = setup();
    expect({
      origin: login.origin,
      params: Object.fromEntries(login.searchParams.entries()),
      path: login.pathname,
    }).toMatchObject({
      origin: "https://mc.us-central1.gcp.commercetools.com",
      params: {
        client_id: "__local:commerce-admin",
        response_type: "id_token",
        scope: "openid project_key:demo-project view:view_products",
      },
      path: "/login/authorize",
    });
    expect(
      buildOidcScope(
        {
          ...environment,
          additionalOAuthScopes: [
            {
              manage: ["manage_business_units"],
              name: "approvals",
              view: ["view_business_units"],
            },
          ],
        },
        "demo-project"
      )
    ).toContain("manage/approvals:manage_business_units");
  });

  it("consumes a correlated callback once and restores the application screen", () => {
    const { authentication, state, token, storage } = setup();
    const hash = `#${new URLSearchParams({ sessionToken: token, state })}`;
    expect(authentication.complete(hash, "demo-project")).toBe(
      `${base}/graphql`
    );
    expect(storage.getItem("sessionToken")).toBe(token);
    expect(authentication.token("demo-project")).toBe(token);
    expect(() => authentication.complete(hash, "demo-project")).toThrow(
      "already been used"
    );
  });

  it("binds local team sign-in to the registered application", () => {
    const teamEnvironment = resolveConfiguration(
      { ...configuration, developmentTeamId: "support-team" },
      "http://localhost:3001"
    );
    const { login } = setup(teamEnvironment);

    expect(login.searchParams.get("client_id")).toBe("__local:commerce-admin");
    expect(login.searchParams.get("scope")).toContain(
      "team_id:support-team application_id:app-123"
    );
    expect(teamEnvironment.applicationIdentifier).toBe(
      "__local:commerce-admin"
    );
  });

  it.each([
    { developmentTeamId: "other-team" },
    { applicationId: "other-registered-app" },
    { oAuthScopes: { manage: ["manage_customers"], view: ["view_products"] } },
  ])(
    "requires a fresh session after authorization configuration changes: %j",
    (change) => {
      const selected = { ...configuration, developmentTeamId: "support-team" };
      const teamEnvironment = resolveConfiguration(
        selected,
        "http://localhost:3001"
      );
      const { authentication, storage, state, token, now } =
        setup(teamEnvironment);
      authentication.complete(
        `#${new URLSearchParams({ sessionToken: token, state })}`,
        "demo-project"
      );
      const changed = createAuthentication(
        resolveConfiguration(
          { ...selected, ...change },
          "http://localhost:3001"
        ),
        storage,
        () => now
      );

      expect(changed.token("demo-project")).toBeNull();
      expect(storage.getItem("sessionToken")).toBeNull();
      expect(storage.getItem("sessionScope")).toBeNull();
    }
  );

  it("rejects a callback if its selected team changed during sign-in", () => {
    const teamEnvironment = resolveConfiguration(
      { ...configuration, developmentTeamId: "support-team" },
      "http://localhost:3001"
    );
    const { storage, state, token, now } = setup(teamEnvironment);
    const changed = createAuthentication(
      resolveConfiguration(
        { ...configuration, developmentTeamId: "other-team" },
        "http://localhost:3001"
      ),
      storage,
      () => now
    );

    expect(() =>
      changed.complete(
        `#${new URLSearchParams({ sessionToken: token, state })}`,
        "demo-project"
      )
    ).toThrow("correlated");
    expect(storage.getItem("sessionToken")).toBeNull();
  });

  it("rejects callbacks for another project and expired requests", () => {
    const first = setup();
    expect(() =>
      first.authentication.complete(
        `#${new URLSearchParams({ sessionToken: first.token, state: first.state })}`,
        "other-project"
      )
    ).toThrow("correlated");
    const second = setup();
    const expired = createAuthentication(
      environment,
      second.storage,
      () => second.now + 700_000
    );
    expect(() =>
      expired.complete(
        `#${new URLSearchParams({ sessionToken: second.token, state: second.state })}`,
        "demo-project"
      )
    ).toThrow("correlated");
  });
});

describe("Merchant Center project routes and permissions", () => {
  it("preserves the project prefix and confines return paths to this application", () => {
    expect(applicationPath("demo-project", "commerce-admin", "graphql")).toBe(
      `${base}/graphql`
    );
    expect(projectKeyFromPath(`${base}/graphql`, "commerce-admin")).toBe(
      "demo-project"
    );
    expect(
      projectKeyFromPath("/other-project/products", "commerce-admin")
    ).toBeUndefined();
    for (const destination of [
      "//outside.example/path",
      `${base}/../../logout`,
      "/other-project/commerce-admin",
      "https://outside.example",
    ]) {
      expect(safeReturnPath(destination, base)).toBe(base);
    }
  });

  it("uses native permission names and allows Manage to imply View for the same group", () => {
    expect(applicationPermissionKeys("commerce-admin")).toStrictEqual({
      Manage: "ManageCommerceAdmin",
      View: "ViewCommerceAdmin",
    });
    expect(applicationPermissionKeys("admin-2").View).toBe("ViewAdmin/2");
    expect(applicationPermissionKeys("commerce_operations").View).toBe(
      "ViewCommerce_Operations"
    );
    const permissions = permissionChecker([
      { name: "canManageCommerceAdmin", value: true },
      { name: "canViewOtherAdmin", value: false },
    ]);
    expect(
      [
        "ViewCommerceAdmin",
        "ManageCommerceAdmin",
        "ViewOtherAdmin",
        "ManageOtherAdmin",
      ].map(permissions.has)
    ).toStrictEqual([true, true, false, false]);
  });

  it("rejects unknown clouds and untrusted application origins", () => {
    expect(() =>
      resolveConfiguration(
        { ...configuration, cloudIdentifier: "other" },
        "http://localhost:3001"
      )
    ).toThrow("cloud");
    expect(() =>
      resolveConfiguration(configuration, "https://other.example")
    ).toThrow("through Merchant Center");
  });

  it("accepts registered entry points with underscores and leading digits", () => {
    const named = resolveConfiguration(
      { ...configuration, entryPointUriPath: "2_commerce_operations" },
      "http://localhost:3001"
    );
    expect(named.applicationId).toBe("__local:2_commerce_operations");
  });

  it("requires a registered application for team-restricted local testing", () => {
    expect(() =>
      resolveConfiguration(
        {
          ...configuration,
          applicationId: undefined,
          developmentTeamId: "support-team",
        },
        "http://localhost:3001"
      )
    ).toThrow("NEXT_PUBLIC_CT_ADMIN_APPLICATION_ID");
  });
});
