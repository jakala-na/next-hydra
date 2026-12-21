import { AuthUsers } from "@repo/auth-contract/users";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { WorkOSAuthUser } from "./users";
import { authUsersLayerWith } from "./users";

const user = {
  email: "buyer@example.com",
  emailVerified: true,
  firstName: "Buyer",
  id: "user-1",
  lastName: null,
};
const read = (getUser: () => Promise<WorkOSAuthUser>) =>
  AuthUsers.pipe(
    Effect.flatMap((users) => users.getById("user-1")),
    Effect.provide(authUsersLayerWith(getUser))
  );
describe("WorkOS authenticated user lookup", () => {
  it("preserves the provider's verified-email status", async () => {
    await expect(
      Effect.runPromise(read(async () => await Promise.resolve(user)))
    ).resolves.toMatchObject({
      emailVerified: true,
      user: { email: "buyer@example.com", id: "user-1" },
    });
  });

  it("rejects a response identifying a different user", async () => {
    await expect(
      Effect.runPromise(
        read(async () => await Promise.resolve({ ...user, id: "user-2" })).pipe(
          Effect.flip
        )
      )
    ).resolves.toMatchObject({ reason: "unexpectedResponse" });
  });

  it.each([
    { reason: "notFound", status: 404 },
    { reason: "unavailable", status: 503 },
  ])(
    "classifies a $status identity lookup response",
    async ({ status, reason }) => {
      const error = await Effect.runPromise(
        read(
          async () =>
            await Promise.reject(
              Object.assign(new Error("Lookup failed"), { status })
            )
        ).pipe(Effect.flip)
      );
      expect(error.reason).toBe(reason);
    }
  );
});
