import { AuthUserId } from "@repo/auth-contract/access-token";
import {
  AuthImpersonation,
  ImpersonationAudit,
} from "@repo/auth-contract/impersonation";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

/* oxlint-disable require-await -- Native-client fixtures implement Promise-based SDK operations. */
import {
  AccessTokenVerifier,
  accessTokenVerifierLayerFromJwtVerifier,
} from "./access-token";
import { workosImpersonationLayerWith } from "./impersonation";
import type { WorkosImpersonationClient } from "./impersonation";
import { workosSessionActor, workosTokenActor } from "./session";

const userId = AuthUserId.make("customer-1");
const session = {
  authMethod: "impersonation",
  createdAt: "2026-11-02T00:00:00Z",
  endedAt: null,
  expiresAt: "2026-11-02T01:00:00Z",
  id: "session-1",
  impersonator: {
    email: "actual-workos-staff@example.test",
    reason: "Native support reason",
  },
  status: "active",
  userId,
};
const client = (
  more: Partial<WorkosImpersonationClient> = {}
): WorkosImpersonationClient => ({
  findUsers: async () => ({ data: [] }),
  getUser: async () => ({
    email: "customer@example.test",
    firstName: null,
    id: userId,
    lastName: null,
  }),
  sessions: async () => ({ data: [session], listMetadata: { after: null } }),
  ...more,
});
describe("WorkOS impersonation adapter", () => {
  it("retains verified impersonation facts separately from the customer subject", async () => {
    const result = await Effect.runPromise(
      AccessTokenVerifier.verify("verified-token").pipe(
        Effect.provide(
          accessTokenVerifierLayerFromJwtVerifier({
            verifyAccessToken: async () =>
              await Promise.resolve({
                act: { sub: "support@example.test" },
                sid: "customer-session",
                sub: "customer-1",
              }),
          })
        )
      )
    );
    expect(result).toMatchObject({
      actor: { email: "support@example.test", provider: "workos" },
      authUserId: "customer-1",
      sessionId: "customer-session",
    });
    expect(result.permissions.has("impersonation.start")).toBeFalsy();
  });

  it("hands off to the dashboard without claiming a session was started", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* (yield* AuthImpersonation).launch({
          actor: { issuer: "admin", subject: "requested-by-admin" },
          reason: "Requested support",
          userId,
        });
      }).pipe(
        Effect.provide(workosImpersonationLayerWith(client(), "environment-1"))
      )
    );
    expect(result).toEqual({
      mode: "providerDashboard",
      url: "https://dashboard.workos.com/environment-1/users/customer-1/details?dialog=impersonate",
    });
  });

  it("audits the actual native impersonator and reason without inventing a staff ID", async () => {
    const page = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* (yield* ImpersonationAudit).list({ userId });
      }).pipe(
        Effect.provide(workosImpersonationLayerWith(client(), "environment-1"))
      )
    );
    expect(page.items[0]?.actor).toEqual({
      claims: session.impersonator,
      email: session.impersonator.email,
      provider: "workos",
      reason: session.impersonator.reason,
    });
    expect(page.items[0]?.actor.subject).toBeUndefined();
  });

  it("preserves pagination through ordinary sessions", async () => {
    const page = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* (yield* ImpersonationAudit).list({ userId });
      }).pipe(
        Effect.provide(
          workosImpersonationLayerWith(
            client({
              sessions: async () => ({
                data: [
                  {
                    ...session,
                    authMethod: "password",
                    impersonator: undefined,
                  },
                ],
                listMetadata: { after: "next-page" },
              }),
            }),
            "environment-1"
          )
        )
      )
    );
    expect(page).toEqual({
      auditUrl:
        "https://dashboard.workos.com/environment-1/users/customer-1/details",
      coverage: "active",
      items: [],
      nextCursor: "next-page",
    });
  });

  it("rejects missing native impersonator facts on an impersonation session", async () => {
    await expect(
      Effect.runPromise(
        Effect.gen(function* () {
          return yield* (yield* ImpersonationAudit).list({ userId });
        }).pipe(
          Effect.provide(
            workosImpersonationLayerWith(
              client({
                sessions: async () => ({
                  data: [{ ...session, impersonator: undefined }],
                  listMetadata: { after: null },
                }),
              }),
              "environment-1"
            )
          )
        )
      )
    ).rejects.toMatchObject({ reason: "invalidData" });
  });

  it("preserves session and token impersonation facts", () => {
    expect(workosSessionActor(session.impersonator)).toMatchObject({
      email: session.impersonator.email,
      reason: session.impersonator.reason,
    });
    expect(workosTokenActor({ sub: session.impersonator.email })).toMatchObject(
      { email: session.impersonator.email }
    );
  });
});
