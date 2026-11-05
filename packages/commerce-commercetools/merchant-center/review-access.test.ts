import { describe, expect, it } from "@effect/vitest";
import {
  REGISTRATION_READ_PERMISSION,
  REGISTRATION_DECIDE_PERMISSION,
} from "@repo/company-registration/permission-definitions";
import type { RegistrationPermission } from "@repo/company-registration/permission-definitions";
import { RegistrationReviewAccess } from "@repo/company-registration/services/registration-review-access";
import { Effect, Result } from "effect";
import { generateKeyPair, SignJWT, jwtVerify } from "jose";

import { merchantCenterReviewAccessLayerFrom } from "./review-access";

const issuer = "https://mc-api.us-central1.gcp.commercetools.com";
const audience = "https://api.example.com";
const projectKey = "demo-project";
const keys = await generateKeyPair("RS256");
const layer = merchantCenterReviewAccessLayerFrom({
  audience,
  entryPoint: "admin",
  issuer,
  projectKey,
  verify: async (token) => {
    const verified = await jwtVerify(token, keys.publicKey, {
      algorithms: ["RS256"],
      audience,
      issuer,
      requiredClaims: ["sub", "exp"],
    });
    return verified.payload;
  },
});
const token = async (
  permissions: readonly string[],
  overrides: {
    readonly type?: string;
    readonly [claim: `${string}/claims/project_key`]: string | undefined;
    readonly [claim: `${string}/claims/user_permissions`]:
      | readonly string[]
      | undefined;
  } = {}
) =>
  await new SignJWT({
    type: "exchange",
    [`${issuer}/claims/project_key`]: projectKey,
    [`${issuer}/claims/user_permissions`]: permissions,
    ...overrides,
  })
    .setProtectedHeader({ alg: "RS256" })
    .setSubject("merchant-1")
    .setIssuer(issuer)
    .setAudience(audience)
    .setExpirationTime("60s")
    .sign(keys.privateKey);
const authorize = async (
  credential: string,
  permission:
    | typeof REGISTRATION_READ_PERMISSION
    | typeof REGISTRATION_DECIDE_PERMISSION
) =>
  await Effect.runPromise(
    Effect.result(
      RegistrationReviewAccess.pipe(
        Effect.flatMap((access) => access.authorize(credential, permission)),
        Effect.provide(layer)
      )
    )
  );

describe("Merchant Center Registration review access", () => {
  it("uses the signed subject for the reviewer without inventing an email", async () => {
    const result = await authorize(
      await token(["canManageAdmin"]),
      REGISTRATION_DECIDE_PERMISSION
    );
    const reviewer = Result.getOrThrow(result);
    expect(reviewer.authUserId).toBe(`merchant-center:${issuer}:merchant-1`);
    expect(reviewer.email).toBeUndefined();
  });

  it("lets a viewer read but refuses a decision", async () => {
    const credential = await token(["canViewAdminRegistrations"]);
    expect(
      Result.isSuccess(
        await authorize(credential, REGISTRATION_READ_PERMISSION)
      )
    ).toBeTruthy();
    const denied = await authorize(credential, REGISTRATION_DECIDE_PERMISSION);
    expect(Result.isFailure(denied) && denied.failure._tag).toBe(
      "RegistrationApiForbidden"
    );
  });

  it("manage permission includes read access", async () => {
    expect(
      Result.isSuccess(
        await authorize(
          await token(["canManageAdminRegistrations"]),
          REGISTRATION_READ_PERMISSION
        )
      )
    ).toBeTruthy();
  });

  it("requires feature authority beyond shell View", async () => {
    const permissions: readonly RegistrationPermission[] = [
      REGISTRATION_READ_PERMISSION,
      REGISTRATION_DECIDE_PERMISSION,
    ];
    for (const permission of permissions) {
      const denied = await authorize(await token(["canViewAdmin"]), permission);
      expect(Result.isFailure(denied) && denied.failure._tag).toBe(
        "RegistrationApiForbidden"
      );
    }
  });

  it("keeps impersonation grants outside registration administration", async () => {
    const denied = await authorize(
      await token(["canManageAdminImpersonation"]),
      REGISTRATION_READ_PERMISSION
    );
    expect(Result.isFailure(denied) && denied.failure._tag).toBe(
      "RegistrationApiForbidden"
    );
  });

  it.each([
    { [`${issuer}/claims/project_key`]: "other-project" },
    { [`${issuer}/claims/user_permissions`]: undefined },
    {
      [`${issuer}/claims/user_permissions`]: ["canManageOtherApp"],
    },
  ])(
    "refuses access outside the configured Project and application: %j",
    async (overrides) => {
      const denied = await authorize(
        await token(["canManageAdmin"], overrides),
        REGISTRATION_DECIDE_PERMISSION
      );
      expect(Result.isFailure(denied) && denied.failure._tag).toBe(
        "RegistrationApiForbidden"
      );
    }
  );

  it("refuses a non-exchange token", async () => {
    const denied = await authorize(
      await token(["canManageAdmin"], { type: "session" }),
      REGISTRATION_DECIDE_PERMISSION
    );
    expect(Result.isFailure(denied) && denied.failure._tag).toBe(
      "RegistrationApiUnauthorized"
    );
  });

  it.each(["signature", "recipient", "issuer", "expiry"])(
    "rejects an invalid %s",
    async (failure) => {
      const wrongKeys = await generateKeyPair("RS256");
      const invalid = await new SignJWT({ type: "exchange" })
        .setProtectedHeader({ alg: "RS256" })
        .setSubject("merchant-1")
        .setIssuer(failure === "issuer" ? "https://other.example.com" : issuer)
        .setAudience(
          failure === "recipient" ? "https://wrong-api.example.com" : audience
        )
        .setIssuedAt()
        .setExpirationTime(failure === "expiry" ? "-60s" : "60s")
        .sign(failure === "signature" ? wrongKeys.privateKey : keys.privateKey);
      const denied = await authorize(invalid, REGISTRATION_READ_PERMISSION);
      expect(Result.isFailure(denied) && denied.failure._tag).toBe(
        "RegistrationApiUnauthorized"
      );
    }
  );
});
