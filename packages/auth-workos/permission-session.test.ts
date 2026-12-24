import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  WorkosPermissionSession,
  workosPermissionSessionLayerWith,
} from "./permissions";
import type {
  WorkosPermissionSessionReader,
  WorkosPermissionSessionSource,
} from "./permissions";

const session = {
  accessToken: "authenticated-session-token",
  user: { id: "alice" },
} satisfies WorkosPermissionSessionSource;

const read = (reader: WorkosPermissionSessionReader) =>
  WorkosPermissionSession.pipe(
    Effect.flatMap((source) => source.read),
    Effect.provide(workosPermissionSessionLayerWith(reader))
  );

describe("WorkOS permission session", () => {
  it("reads claims only from the authenticated session's token", async () => {
    const tokens: string[] = [];
    const source = read({
      readClaims: async (token) => {
        tokens.push(token);
        return await Promise.resolve({
          app_permissions: '{"grants":[],"version":1}',
          sub: "alice",
        });
      },
      readSession: async () => await Promise.resolve(session),
    });

    await expect(Effect.runPromise(source)).resolves.toMatchObject({
      app_permissions: '{"grants":[],"version":1}',
      sub: "alice",
    });
    expect(tokens).toEqual(["authenticated-session-token"]);
  });

  it("does not read token claims for an anonymous session", async () => {
    let claimReads = 0;
    const source = read({
      readClaims: async () => {
        claimReads += 1;
        return await Promise.resolve({});
      },
      readSession: async () => await Promise.resolve({ user: null }),
    });

    await expect(Effect.runPromise(source)).resolves.toBeUndefined();
    expect(claimReads).toBe(0);
  });

  it("preserves the active organization's native permission claims", async () => {
    await expect(
      Effect.runPromise(
        read({
          readClaims: async () =>
            await Promise.resolve({
              org_id: "org-admin",
              permissions: ["registration.decide"],
              sub: "alice",
            }),
          readSession: async () =>
            await Promise.resolve({ ...session, organizationId: "org-admin" }),
        })
      )
    ).resolves.toMatchObject({
      org_id: "org-admin",
      permissions: ["registration.decide"],
      sub: "alice",
    });
  });

  it.each([{ sub: "bob" }, { org_id: "org-other", sub: "alice" }, {}])(
    "rejects claims inconsistent with the authenticated session: %j",
    async (claims) => {
      await expect(
        Effect.runPromise(
          read({
            readClaims: async () => await Promise.resolve(claims),
            readSession: async () => await Promise.resolve(session),
          }).pipe(Effect.flip)
        )
      ).resolves.toMatchObject({ reason: "invalidGrant" });
    }
  );

  it.each(["session", "claims"])(
    "preserves an unavailable %s reader as a typed failure",
    async (failurePoint) => {
      const unavailable = new Error("AuthKit unavailable");
      await expect(
        Effect.runPromise(
          read({
            readClaims: async () =>
              await (failurePoint === "claims"
                ? Promise.reject(unavailable)
                : Promise.resolve({ sub: "alice" })),
            readSession: async () =>
              await (failurePoint === "session"
                ? Promise.reject(unavailable)
                : Promise.resolve(session)),
          }).pipe(Effect.flip)
        )
      ).resolves.toMatchObject({ reason: "unavailable" });
    }
  );

  it("reads the current session on each execution", async () => {
    let current: WorkosPermissionSessionSource = session;
    let sessionReads = 0;
    let claimReads = 0;
    const source = read({
      readClaims: async () => {
        claimReads += 1;
        return await Promise.resolve({ sub: "alice" });
      },
      readSession: async () => {
        sessionReads += 1;
        return await Promise.resolve(current);
      },
    });

    await expect(Effect.runPromise(source)).resolves.toMatchObject({
      sub: "alice",
    });
    current = { user: null };
    await expect(Effect.runPromise(source)).resolves.toBeUndefined();
    expect(sessionReads).toBe(2);
    expect(claimReads).toBe(1);
  });
});
