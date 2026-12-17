/* oxlint-disable eslint/require-await -- SDK mocks implement asynchronous contracts with immediate deterministic values. */
/* oxlint-disable vitest/max-expects -- This integration scenario verifies one complete provisioning and retry protocol. */
import { PermissionGrant } from "@repo/auth-contract/permissions";
import { AuthUserInput } from "@repo/auth-contract/user-input";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { makeWorkosDataProvisioner } from "./data-provisioning";
import type {
  WorkosProvisioningUsers,
  WorkosProvisioningMetadata,
} from "./data-provisioning";

describe("WorkOS setup data", () => {
  it("rejects grants exceeding WorkOS metadata limits before sending an update", async () => {
    let updates = 0;
    const users: WorkosProvisioningUsers = {
      getUser: async () => ({
        id: "user-1",
        externalId: "buyer",
        email: "buyer@example.com",
        firstName: null,
        lastName: null,
        profilePictureUrl: null,
        metadata: {},
      }),
      getUserByExternalId: async () => {
        throw new Error("unexpected");
      },
      createUser: async () => {
        throw new Error("unexpected");
      },
      updateUser: async () => {
        updates += 1;
        throw new Error("unexpected");
      },
    };
    const adapter = makeWorkosDataProvisioner("test", Effect.succeed(users));
    const grant = Schema.decodeUnknownSync(PermissionGrant)({
      authUserId: "user-1",
      scope: { type: "business-unit", id: "unit-1" },
      permissions: ["permission".repeat(100)],
    });
    const failure = await Effect.runPromise(
      adapter.setGrant(grant).pipe(Effect.flip)
    );
    expect(failure.message).toContain("600-character ASCII");
    expect(updates).toBe(0);
  });

  it("uses external keys, leaves email unverified and merges scoped permission metadata", async () => {
    const input = Schema.decodeSync(AuthUserInput)({
      email: "buyer@example.com",
      key: "buyer",
    });
    let exists = false;
    let metadata: WorkosProvisioningMetadata = {
      application_permissions: JSON.stringify({
        grants: [
          {
            permissions: ["existing.permission"],
            scope: { id: "other-unit", type: "business-unit" },
          },
        ],
        version: 1,
      }),
      unrelated: "keep",
    };
    const user = () => ({
      email: input.email,
      externalId: "buyer",
      firstName: null,
      id: "workos-user-1",
      lastName: null,
      metadata,
      profilePictureUrl: null,
    });
    const writes: Parameters<WorkosProvisioningUsers["createUser"]>[0][] = [];
    const users: WorkosProvisioningUsers = {
      createUser: async (value) => {
        writes.push(value);
        exists = true;
        return user();
      },
      getUser: async () => user(),
      getUserByExternalId: async (key) => {
        expect(key).toBe("buyer");
        if (!exists) {
          throw Object.assign(new Error("not found"), { status: 404 });
        }
        return user();
      },
      updateUser: async (value) => {
        metadata = {
          ...metadata,
          ...Object.fromEntries(
            Object.entries(value.metadata ?? {}).filter(
              (entry): entry is [string, string] => entry[1] !== null
            )
          ),
        };
        return user();
      },
    };
    const adapter = makeWorkosDataProvisioner(
      "test-client",
      Effect.succeed(users)
    );
    await Effect.runPromise(adapter.upsertUser(input));
    await Effect.runPromise(adapter.upsertUser(input));
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      emailVerified: false,
      externalId: "buyer",
    });
    expect(writes[0]).not.toHaveProperty("password");
    const grant = Schema.decodeSync(PermissionGrant)({
      authUserId: "workos-user-1",
      permissions: ["company.members.invite"],
      scope: { id: "unit-1", type: "business-unit" },
    });
    await Effect.runPromise(adapter.setGrant(grant));
    await Effect.runPromise(adapter.setGrant(grant));
    expect(metadata.unrelated).toBe("keep");
    expect(
      JSON.parse(metadata.application_permissions ?? "null")
    ).toMatchObject({
      grants: [
        { scope: { id: "other-unit" } },
        { permissions: ["company.members.invite"], scope: { id: "unit-1" } },
      ],
    });
    await expect(
      Effect.runPromise(
        adapter
          .setGrant({ ...grant, scope: { id: "admin", type: "organization" } })
          .pipe(Effect.isFailure)
      )
    ).resolves.toBeTruthy();
  });

  it("does not treat a provider read failure as a missing user", async () => {
    let creates = 0;
    const adapter = makeWorkosDataProvisioner(
      "test",
      Effect.succeed({
        createUser: () => {
          creates += 1;
          throw new Error("unexpected");
        },
        getUser: () => {
          throw new Error("unexpected");
        },
        getUserByExternalId: () => {
          throw Object.assign(new Error("unavailable"), { status: 503 });
        },
        updateUser: () => {
          throw new Error("unexpected");
        },
      })
    );
    await expect(
      Effect.runPromise(
        adapter
          .upsertUser(
            Schema.decodeSync(AuthUserInput)({
              email: "buyer@example.com",
              key: "buyer",
            })
          )
          .pipe(Effect.isFailure)
      )
    ).resolves.toBeTruthy();
    expect(creates).toBe(0);
  });
});
