import { AuthUserId } from "@repo/auth-contract/access-token";
import {
  PermissionAdapter,
  PermissionCheckFailure,
  permissionAdapterFromGrants,
  permissionGrantFromDocument,
} from "@repo/auth-contract/permissions";
import type {
  PermissionContext,
  PermissionGrant,
} from "@repo/auth-contract/permissions";
import {
  RoleAssignmentsSource,
  scopedRolesFromDocument,
} from "@repo/auth-contract/role-assignments";
import { Context, Effect, Layer, Schema } from "effect";

export const WORKOS_PERMISSION_METADATA_KEY = "application_permissions";
export const WORKOS_PERMISSION_CLAIM = "app_permissions";

/** These claims must come from a verified WorkOS session/token, not a raw JWT decode. */
export const WorkosPermissionClaims = Schema.Struct({
  [WORKOS_PERMISSION_CLAIM]: Schema.optionalKey(Schema.Json),
  org_id: Schema.optionalKey(Schema.NonEmptyString),
  permissions: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
  app_roles: Schema.optionalKey(Schema.Json),
  sub: AuthUserId,
});
export type WorkosPermissionClaims = typeof WorkosPermissionClaims.Type;

/** Request-aware reader; its implementation owns authentication and token freshness. */
export class WorkosPermissionSession extends Context.Service<
  WorkosPermissionSession,
  {
    readonly read: Effect.Effect<
      WorkosPermissionClaims | undefined,
      PermissionCheckFailure
    >;
  }
>()("@repo/auth-workos/WorkosPermissionSession") {}

const invalidGrant = (message: string, cause?: unknown) =>
  new PermissionCheckFailure({ cause, message, reason: "invalidGrant" });

/** Decode only after the calling session/token adapter has authenticated the claims. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- This is the decoding seam for externally verified JWT claims.
export const decodeWorkosPermissionClaims = (claims: unknown) =>
  Schema.decodeUnknownEffect(WorkosPermissionClaims)(claims).pipe(
    Effect.mapError((cause) =>
      invalidGrant("WorkOS permission claims are invalid.", cause)
    )
  );

export type WorkosPermissionSessionSource =
  | { readonly user: null }
  | {
      readonly accessToken: string;
      readonly organizationId?: string;
      readonly user: { readonly id: string };
    };

export interface WorkosPermissionSessionReader {
  readonly readSession: () => Promise<WorkosPermissionSessionSource>;
  // oxlint-disable-next-line anti-slop/no-unknown-returns -- External verified JWT claims are decoded immediately after this I/O call.
  readonly readClaims: (accessToken: string) => Promise<unknown>;
}

const unavailable = (cause: unknown) =>
  new PermissionCheckFailure({
    cause,
    message: "The WorkOS permission session could not be read.",
    reason: "unavailable",
  });

/** The reader must authenticate the session before its token's claims are read. */
export const workosPermissionSessionLayerWith = ({
  readClaims,
  readSession,
}: WorkosPermissionSessionReader) =>
  Layer.succeed(WorkosPermissionSession, {
    read: Effect.gen(function* () {
      const session = yield* Effect.tryPromise({
        catch: unavailable,
        try: readSession,
      });
      if (session.user === null) {
        return undefined;
      }
      const raw = yield* Effect.tryPromise({
        catch: unavailable,
        try: async () => await readClaims(session.accessToken),
      });
      const claims = yield* decodeWorkosPermissionClaims(raw);
      if (
        claims.sub !== session.user.id ||
        claims.org_id !== session.organizationId
      ) {
        return yield* invalidGrant(
          "The WorkOS permission claims do not match the authenticated session."
        );
      }
      return claims;
    }),
  });

const organizationGrant = (
  claims: WorkosPermissionClaims,
  context: PermissionContext
): PermissionGrant | undefined =>
  context.scope.type === "organization" && context.scope.id === claims.org_id
    ? {
        authUserId: claims.sub,
        permissions: [...new Set(claims.permissions)],
        scope: context.scope,
      }
    : undefined;

export interface WorkosPermissionAdapterOptions {
  readonly source: "organization" | "metadata";
}

/** Each app explicitly selects one authority source. There is no cross-source fallback. */
export const permissionAdapterLayer = ({
  source,
}: WorkosPermissionAdapterOptions) =>
  Layer.effect(
    PermissionAdapter,
    Effect.gen(function* () {
      const session = yield* WorkosPermissionSession;
      return permissionAdapterFromGrants((context) =>
        Effect.gen(function* () {
          const claims = yield* session.read;
          if (claims === undefined) {
            return undefined;
          }
          if (claims.sub !== context.authUserId) {
            return yield* invalidGrant(
              "The WorkOS permission session belongs to another user."
            );
          }
          return yield* source === "organization"
            ? Effect.succeed(organizationGrant(claims, context))
            : permissionGrantFromDocument(
                { authUserId: claims.sub, scope: context.scope },
                claims[WORKOS_PERMISSION_CLAIM]
              );
        })
      );
    })
  );

export const roleAssignmentsLayer = Layer.effect(
  RoleAssignmentsSource,
  Effect.gen(function* () {
    const session = yield* WorkosPermissionSession;
    return RoleAssignmentsSource.of({
      get: (context) =>
        Effect.gen(function* () {
          const current = yield* session.read;
          if (current === undefined) {
            return [];
          }
          if (current.sub !== context.authUserId) {
            return yield* invalidGrant(
              "Role assignments belong to another user."
            );
          }
          return yield* scopedRolesFromDocument(context, current.app_roles);
        }),
    });
  })
);
