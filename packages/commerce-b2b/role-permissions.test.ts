import {
  AuthUserId,
  VerifiedAccessToken,
} from "@repo/auth-contract/access-token";
import { PermissionAdapter } from "@repo/auth-contract/permissions";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { companyTokenPermissionAdapterLayer } from "./role-permissions";

describe("Company role permissions", () => {
  it("derives current action grants independently for each selected Business Unit", async () => {
    const authUserId = AuthUserId.make("alice");
    const token = new VerifiedAccessToken({
      authUserId,
      roleAssignments: {
        scopes: {
          "business-unit": {
            acme: ["admin", "buyer"],
            beta: ["buyer"],
            custom: ["unknown"],
          },
        },
        version: 1,
      },
    });
    const has = async (id: string, permission: string) =>
      await Effect.runPromise(
        Effect.gen(function* () {
          const adapter = yield* PermissionAdapter;
          return yield* adapter.has(
            { authUserId, scope: { id, type: "business-unit" } },
            permission
          );
        }).pipe(Effect.provide(companyTokenPermissionAdapterLayer(token)))
      );
    await expect(has("acme", "company.members.invite")).resolves.toBeTruthy();
    await expect(has("beta", "company.members.invite")).resolves.toBeFalsy();
    await expect(has("beta", "company.orders.read")).resolves.toBeTruthy();
    await expect(has("missing", "company.orders.read")).resolves.toBeFalsy();
    await expect(has("custom", "company.members.invite")).resolves.toBeFalsy();
  });
});
