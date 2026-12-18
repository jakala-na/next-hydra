import { AuthUserId } from "@repo/auth-contract/access-token";
import {
  PermissionAdapter,
  PermissionCheckFailure,
  Permissions,
} from "@repo/auth-contract/permissions";
import type {
  PermissionContext,
  PermissionGrants,
} from "@repo/auth-contract/permissions";
import { RoleAssignmentsSource } from "@repo/auth-contract/role-assignments";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import {
  WorkosPermissionSession,
  decodeWorkosPermissionClaims,
  roleAssignmentsLayer,
  permissionAdapterLayer,
} from "./permissions";
import type {
  WorkosPermissionAdapterOptions,
  WorkosPermissionClaims,
} from "./permissions";

const alice = AuthUserId.make("alice");
const companyContext: PermissionContext = {
  authUserId: alice,
  scope: { id: "warehouse-east", type: "business-unit" },
};
const organizationContext: PermissionContext = {
  authUserId: alice,
  scope: { id: "org-admin", type: "organization" },
};
const document = {
  grants: [
    { permissions: ["members.invite"], scope: companyContext.scope },
    {
      permissions: ["orders.viewAll"],
      scope: { id: "warehouse-west", type: "business-unit" },
    },
  ],
  version: 1,
} satisfies PermissionGrants;

const check = (
  source: WorkosPermissionAdapterOptions["source"],
  claims: Effect.Effect<
    WorkosPermissionClaims | undefined,
    PermissionCheckFailure
  >,
  context = companyContext,
  permission = "members.invite"
) =>
  Permissions.pipe(
    Effect.flatMap((permissions) => permissions.has(permission)),
    Effect.provide(
      Permissions.layer(context).pipe(
        Layer.provide(
          permissionAdapterLayer({ source }).pipe(
            Layer.provide(
              Layer.succeed(WorkosPermissionSession, { read: claims })
            )
          )
        )
      )
    )
  );

describe("WorkOS permission adapters", () => {
  it("uses native permissions for the exact active organization", async () => {
    const claims = Effect.succeed({
      org_id: organizationContext.scope.id,
      permissions: ["registration.decide"],
      sub: alice,
    });

    await expect(
      Effect.runPromise(
        check(
          "organization",
          claims,
          organizationContext,
          "registration.decide"
        )
      )
    ).resolves.toBeTruthy();
    await expect(
      Effect.runPromise(
        check("organization", claims, organizationContext, "registration.read")
      )
    ).resolves.toBeFalsy();
  });

  it.each([
    { id: "org-another", type: "organization" },
    { id: "org-admin", type: "business-unit" },
  ])(
    "does not apply organization permissions to another scope: %j",
    async (scope) => {
      await expect(
        Effect.runPromise(
          check(
            "organization",
            Effect.succeed({
              org_id: "org-admin",
              permissions: ["members.invite"],
              sub: alice,
            }),
            { ...organizationContext, scope }
          )
        )
      ).resolves.toBeFalsy();
    }
  );

  it("denies organization authority without an active organization", async () => {
    await expect(
      Effect.runPromise(
        check(
          "organization",
          Effect.succeed({ permissions: ["members.invite"], sub: alice }),
          organizationContext
        )
      )
    ).resolves.toBeFalsy();
  });

  it.each([document, JSON.stringify(document)])(
    "reads scoped metadata grants without an Organization: %j",
    async (app_permissions) => {
      const claims = Effect.succeed({ app_permissions, sub: alice });

      await expect(
        Effect.runPromise(check("metadata", claims))
      ).resolves.toBeTruthy();
      await expect(
        Effect.runPromise(
          check("metadata", claims, {
            ...companyContext,
            scope: { id: "warehouse-west", type: "business-unit" },
          })
        )
      ).resolves.toBeFalsy();
      await expect(
        Effect.runPromise(
          check("metadata", claims, {
            ...companyContext,
            scope: { id: "warehouse-east", type: "project" },
          })
        )
      ).resolves.toBeFalsy();
    }
  );

  it("does not use native organization permissions as a metadata fallback", async () => {
    await expect(
      Effect.runPromise(
        check(
          "metadata",
          Effect.succeed({
            org_id: "org-admin",
            permissions: ["members.invite"],
            sub: alice,
          }),
          organizationContext
        )
      )
    ).resolves.toBeFalsy();
  });

  it("does not use metadata grants as an organization fallback", async () => {
    await expect(
      Effect.runPromise(
        check(
          "organization",
          Effect.succeed({
            app_permissions: {
              grants: [
                {
                  permissions: ["members.invite"],
                  scope: organizationContext.scope,
                },
              ],
              version: 1,
            },
            org_id: "org-admin",
            permissions: [],
            sub: alice,
          }),
          organizationContext
        )
      )
    ).resolves.toBeFalsy();
  });

  it("leaves irrelevant malformed metadata out of organization checks", async () => {
    await expect(
      Effect.runPromise(
        check(
          "organization",
          Effect.succeed({
            app_permissions: "invalid JSON",
            org_id: "org-admin",
            permissions: ["members.invite"],
            sub: alice,
          }),
          organizationContext
        )
      )
    ).resolves.toBeTruthy();
  });

  it.each(["organization", "metadata"] as const)(
    "denies an anonymous %s check",
    async (source) => {
      let reads = 0;
      await expect(
        Effect.runPromise(
          check(
            source,
            Effect.sync(() => {
              reads += 1;
              return undefined;
            })
          )
        )
      ).resolves.toBeFalsy();
      expect(reads).toBe(1);
    }
  );

  it.each(["organization", "metadata"] as const)(
    "rejects another user's session for %s checks",
    async (source) => {
      await expect(
        Effect.runPromise(
          check(
            source,
            Effect.succeed({
              app_permissions: document,
              org_id: "org-admin",
              permissions: ["members.invite"],
              sub: AuthUserId.make("bob"),
            }),
            source === "organization" ? organizationContext : companyContext
          ).pipe(Effect.flip)
        )
      ).resolves.toMatchObject({ reason: "invalidGrant" });
    }
  );

  it.each([
    "not JSON",
    { grants: [], version: 2 },
    {
      grants: [
        { permissions: ["members.invite"], scope: companyContext.scope },
        { permissions: [], scope: companyContext.scope },
      ],
      version: 1,
    },
  ])(
    "fails closed for malformed or ambiguous metadata: %j",
    async (app_permissions) => {
      await expect(
        Effect.runPromise(
          check(
            "metadata",
            Effect.succeed({ app_permissions, sub: alice })
          ).pipe(Effect.flip)
        )
      ).resolves.toMatchObject({ reason: "invalidGrant" });
    }
  );

  it("preserves session lookup errors", async () => {
    const failure = new PermissionCheckFailure({
      message: "Session unavailable",
      reason: "unavailable",
    });

    await expect(
      Effect.runPromise(
        check("metadata", Effect.fail(failure)).pipe(Effect.flip)
      )
    ).resolves.toBe(failure);
  });

  it("does not capture a user session when its shared adapter is built", async () => {
    let claims: WorkosPermissionClaims = {
      app_permissions: document,
      sub: alice,
    };
    let reads = 0;
    const adapter = await Effect.runPromise(
      PermissionAdapter.pipe(
        Effect.provide(
          permissionAdapterLayer({ source: "metadata" }).pipe(
            Layer.provide(
              Layer.succeed(WorkosPermissionSession, {
                read: Effect.sync(() => {
                  reads += 1;
                  return claims;
                }),
              })
            )
          )
        )
      )
    );
    expect(reads).toBe(0);
    await expect(
      Effect.runPromise(adapter.has(companyContext, "members.invite"))
    ).resolves.toBeTruthy();

    claims = { sub: AuthUserId.make("bob") };
    await expect(
      Effect.runPromise(
        adapter.has(
          { ...companyContext, authUserId: AuthUserId.make("bob") },
          "members.invite"
        )
      )
    ).resolves.toBeFalsy();
    expect(reads).toBe(2);
  });

  it("decodes externally verified claims and rejects malformed subjects", async () => {
    await expect(
      Effect.runPromise(decodeWorkosPermissionClaims({ sub: "alice" }))
    ).resolves.toMatchObject({ sub: "alice" });
    await expect(
      Effect.runPromise(
        decodeWorkosPermissionClaims({ sub: "" }).pipe(Effect.flip)
      )
    ).resolves.toMatchObject({ reason: "invalidGrant" });
  });
});

describe("workos scoped role claims", () => {
  it("reads only the selected scope of the verified subject", async () => {
    const roles = {
      scopes: {
        "business-unit": {
          "warehouse-east": ["admin"],
          "warehouse-west": ["buyer"],
        },
      },
      version: 1,
    };
    const layer = roleAssignmentsLayer.pipe(
      Layer.provide(
        Layer.succeed(WorkosPermissionSession, {
          read: Effect.succeed({
            app_roles: JSON.stringify(roles),
            sub: alice,
          }),
        })
      )
    );
    const read = (context: PermissionContext) =>
      RoleAssignmentsSource.pipe(
        Effect.flatMap((source) => source.get(context)),
        Effect.provide(layer)
      );
    await expect(Effect.runPromise(read(companyContext))).resolves.toEqual([
      "admin",
    ]);
    await expect(
      Effect.runPromise(
        read({
          ...companyContext,
          scope: { id: "warehouse-west", type: "business-unit" },
        })
      )
    ).resolves.toEqual(["buyer"]);
    const failure = await Effect.runPromise(
      read({ ...companyContext, authUserId: AuthUserId.make("bob") }).pipe(
        Effect.flip
      )
    );
    expect(failure.reason).toBe("invalidGrant");
  });
});
