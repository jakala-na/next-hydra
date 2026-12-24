import { AuthUserId } from "@repo/auth-contract/access-token";
import {
  AuthImpersonation,
  ImpersonationAudit,
  ImpersonationDirectory,
} from "@repo/auth-contract/impersonation";
import type {
  ImpersonationLaunchInput,
  StaffActor,
} from "@repo/auth-contract/impersonation";
import { makeImpersonationHttpHandler } from "@repo/auth-contract/impersonation-http";
import { AuthUser } from "@repo/auth-contract/session";
import { AuthUsers } from "@repo/auth-contract/users";
import { Effect, Layer } from "effect";
import { generateKeyPair, SignJWT, jwtVerify } from "jose";
import { describe, expect, it } from "vitest";

import { merchantCenterImpersonationAuthenticationLayerFrom } from "./impersonation";

const issuer = "https://mc-api.us-central1.gcp.commercetools.com";
const audience = "https://api.example.test";
const keys = await generateKeyPair("RS256");
const token = async (
  permissions: readonly string[],
  project = "demo-project"
) =>
  await new SignJWT({
    type: "exchange",
    [`${issuer}/claims/project_key`]: project,
    [`${issuer}/claims/user_permissions`]: permissions,
  })
    .setProtectedHeader({ alg: "RS256" })
    .setSubject("merchant-1")
    .setIssuer(issuer)
    .setAudience(audience)
    .setExpirationTime("60s")
    .sign(keys.privateKey);
const user = new AuthUser({
  email: "customer@example.test",
  firstName: null,
  id: "customer-1",
  lastName: null,
  profilePictureUrl: null,
});
const fixture = () => {
  const launches: (ImpersonationLaunchInput & {
    readonly actor: StaffActor;
  })[] = [];
  const api = makeImpersonationHttpHandler({
    authentication: merchantCenterImpersonationAuthenticationLayerFrom({
      audience,
      entryPoint: "admin",
      issuer,
      projectKey: "demo-project",
      verify: async (credential) => {
        const verified = await jwtVerify(credential, keys.publicKey, {
          algorithms: ["RS256"],
          audience,
          issuer,
          requiredClaims: ["sub", "exp"],
        });
        return verified.payload;
      },
    }),
    basePath: "/impersonation",
    services: Layer.mergeAll(
      Layer.succeed(AuthUsers, {
        getById: () => Effect.succeed({ emailVerified: true, user }),
      }),
      Layer.succeed(ImpersonationDirectory, {
        find: () => Effect.succeed([user]),
      }),
      Layer.succeed(ImpersonationAudit, {
        list: () => Effect.succeed({ coverage: "history", items: [] }),
      }),
      Layer.succeed(AuthImpersonation, {
        launch: (input) => {
          launches.push(input);
          return Effect.succeed({
            mode: "direct",
            url: "https://identity.example.test/one-use",
          });
        },
      })
    ),
  });
  return { ...api, launches };
};
const request = (credential: string, command = false) =>
  new Request(
    `${audience}/impersonation/${command ? "launch" : "users?query=customer-1"}`,
    command
      ? {
          body: JSON.stringify({
            actor: { issuer: "spoofed", subject: "spoofed" },
            reason: "Support request",
            userId: "customer-1",
          }),
          headers: { authorization: `Bearer ${credential}` },
          method: "POST",
        }
      : { headers: { authorization: `Bearer ${credential}` } }
  );

describe("Merchant Center impersonation API", () => {
  it("allows a viewer to read but refuses ticket issuance", async () => {
    const api = fixture();
    try {
      const credential = await token(["canViewAdminImpersonation"]);
      const read = await api.handler(request(credential));
      const launch = await api.handler(request(credential, true));
      expect(read.status).toBe(200);
      expect(launch.status).toBe(403);
      expect(api.launches).toHaveLength(0);
    } finally {
      await api.dispose();
    }
  });

  it("uses the signed merchant as the actor, ignoring submitted actor fields", async () => {
    const api = fixture();
    try {
      const credential = await token(["canManageAdminImpersonation"]);
      const response = await api.handler(request(credential, true));
      expect(response.status).toBe(200);
      expect(api.launches).toEqual([
        {
          actor: { issuer, subject: "merchant-1" },
          reason: "Support request",
          userId: AuthUserId.make("customer-1"),
        },
      ]);
    } finally {
      await api.dispose();
    }
  });

  it("allows default application Manage to administer impersonation", async () => {
    const api = fixture();
    try {
      const credential = await token(["canManageAdmin"]);
      await expect(api.handler(request(credential))).resolves.toMatchObject({
        status: 200,
      });
      await expect(
        api.handler(request(credential, true))
      ).resolves.toMatchObject({ status: 200 });
      expect(api.launches).toHaveLength(1);
    } finally {
      await api.dispose();
    }
  });

  it.each([
    { permissions: ["canViewAdmin"], project: "demo-project" },
    { permissions: ["canManageAdminRegistrations"], project: "demo-project" },
    { permissions: [], project: "demo-project" },
    {
      permissions: ["canManageOtherApp"],
      project: "demo-project",
    },
    { permissions: ["canManageAdmin"], project: "other-project" },
  ])(
    "isolates Project and application authority: %j",
    async ({ permissions, project }) => {
      const api = fixture();
      try {
        const response = await api.handler(
          request(await token(permissions, project), true)
        );
        expect(response.status).toBe(403);
        expect(api.launches).toHaveLength(0);
      } finally {
        await api.dispose();
      }
    }
  );
});
