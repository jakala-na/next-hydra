import type { SessionActor } from "@repo/auth-contract/actor";
import { AuthSession, AuthUser } from "@repo/auth-contract/session";
import type { AuthPermissionAdapter } from "@repo/auth-contract/session";
import type { NoUserInfo, UserInfo } from "@workos-inc/authkit-nextjs";
import { Schema } from "effect";

export { AuthSessionReadFailure } from "@repo/auth-contract/session";

interface WorkosAuthSessionFields {
  actor?: SessionActor;
  accessToken?: string;
  organizationId?: string;
  permissions: AuthPermissionAdapter;
  sessionId?: string;
  user: AuthUser | null;
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Decode the native AuthKit impersonator at the session boundary.
/* oxlint-disable anti-slop/no-unknown-parameters -- Decode native AuthKit impersonator values and verified act claims at the provider boundary. */
export const workosSessionActor = (
  value: unknown
): SessionActor | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  const claims = Schema.decodeUnknownSync(
    Schema.Record(Schema.String, Schema.Json)
  )(value);
  const actor = Schema.decodeUnknownSync(
    Schema.Struct({
      email: Schema.NonEmptyString,
      reason: Schema.optional(Schema.NullOr(Schema.String)),
    })
  )(claims);
  return {
    claims,
    email: actor.email,
    provider: "workos",
    reason: actor.reason ?? undefined,
  };
};

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Decode the act claim only after JWT verification.
export const workosTokenActor = (value: unknown): SessionActor | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  const claims = Schema.decodeUnknownSync(
    Schema.Record(Schema.String, Schema.Json)
  )(value);
  const actor = Schema.decodeUnknownSync(
    Schema.Struct({ sub: Schema.NonEmptyString })
  )(claims);
  return { claims, email: actor.sub, provider: "workos" };
};

export const workosSessionToAuthSession = (
  session: NoUserInfo | UserInfo
): AuthSession => {
  const authSession: WorkosAuthSessionFields = {
    actor: workosSessionActor(session.impersonator),
    permissions: {
      has: (permission) => session.permissions?.includes(permission) ?? false,
    },
    user: session.user
      ? Schema.decodeSync(AuthUser)({
          email: session.user.email,
          firstName: session.user.firstName,
          id: session.user.id,
          lastName: session.user.lastName,
          profilePictureUrl: session.user.profilePictureUrl,
        })
      : null,
  };

  if (session.accessToken !== undefined) {
    authSession.accessToken = session.accessToken;
  }
  if (session.organizationId !== undefined) {
    authSession.organizationId = session.organizationId;
  }
  if (session.sessionId !== undefined) {
    authSession.sessionId = session.sessionId;
  }

  return Schema.decodeSync(AuthSession)(authSession);
};
