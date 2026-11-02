import { AuthUserId } from "@repo/auth-contract/access-token";
import {
  AuthImpersonation,
  ImpersonationAudit,
  ImpersonationDirectory,
  ImpersonationFailure,
  ImpersonationHistory,
} from "@repo/auth-contract/impersonation";
import { AuthUser } from "@repo/auth-contract/session";
import { WorkOS } from "@workos-inc/node";
import { Config, Effect, Layer, Schema } from "effect";

import { workosSessionActor } from "./session";

const NativeUser = Schema.Struct({
  email: Schema.String,
  firstName: Schema.NullOr(Schema.String),
  id: Schema.NonEmptyString,
  lastName: Schema.NullOr(Schema.String),
  profilePictureUrl: Schema.optional(Schema.NullOr(Schema.String)),
});
const NativeSession = Schema.Struct({
  authMethod: Schema.String,
  createdAt: Schema.NonEmptyString,
  endedAt: Schema.NullOr(Schema.String),
  expiresAt: Schema.NonEmptyString,
  id: Schema.NonEmptyString,
  impersonator: Schema.optional(
    Schema.Struct({
      email: Schema.NonEmptyString,
      reason: Schema.NullOr(Schema.String),
    })
  ),
  status: Schema.NonEmptyString,
  userId: Schema.NonEmptyString,
});
export interface WorkosImpersonationClient {
  readonly getUser: (id: string) => Promise<typeof NativeUser.Type>;
  readonly findUsers: (
    email: string
  ) => Promise<{ readonly data: readonly (typeof NativeUser.Type)[] }>;
  readonly sessions: (
    userId: string,
    after?: string
  ) => Promise<{
    readonly data: readonly (typeof NativeSession.Type)[];
    readonly listMetadata: { readonly after?: string | null };
  }>;
}
const read = <A>(request: () => Promise<A>) =>
  Effect.tryPromise({
    catch: () => new ImpersonationFailure({ reason: "unavailable" }),
    try: request,
  });
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Decode native SDK replies at their transport boundary.
const decode = <A, I>(schema: Schema.Codec<A, I>, value: unknown) =>
  Schema.decodeUnknownEffect(schema)(value).pipe(
    Effect.mapError(() => new ImpersonationFailure({ reason: "invalidData" }))
  );
export const workosImpersonationLayerWith = (
  client: WorkosImpersonationClient,
  environmentId: string
) =>
  Layer.mergeAll(
    Layer.succeed(AuthImpersonation, {
      launch: ({ userId }) =>
        Effect.succeed({
          mode: "providerDashboard" as const,
          url: `https://dashboard.workos.com/${encodeURIComponent(environmentId)}/users/${encodeURIComponent(userId)}/details?dialog=impersonate`,
        }),
    }),
    Layer.succeed(ImpersonationDirectory, {
      find: (query) =>
        Effect.gen(function* () {
          const response = yield* read(async () =>
            query.includes("@")
              ? await client.findUsers(query)
              : await client.getUser(query).then((user) => ({ data: [user] }))
          );
          const page = yield* decode(
            Schema.Struct({ data: Schema.Array(NativeUser) }),
            response
          );
          return page.data
            .filter((user) =>
              query.includes("@")
                ? user.email.toLowerCase() === query.toLowerCase()
                : user.id === query
            )
            .map(
              (user) =>
                new AuthUser({
                  ...user,
                  profilePictureUrl: user.profilePictureUrl ?? null,
                })
            );
        }),
    }),
    Layer.succeed(ImpersonationAudit, {
      list: ({ userId, cursor }) =>
        Effect.gen(function* () {
          const response = yield* read(
            async () => await client.sessions(userId, cursor)
          );
          const page = yield* decode(
            Schema.Struct({
              data: Schema.Array(NativeSession),
              listMetadata: Schema.Struct({
                after: Schema.optional(Schema.NullOr(Schema.String)),
              }),
            }),
            response
          );
          if (
            page.data.some(
              (session) =>
                session.userId !== userId ||
                (session.authMethod === "impersonation" &&
                  !session.impersonator)
            )
          ) {
            return yield* new ImpersonationFailure({ reason: "invalidData" });
          }
          return yield* Effect.try({
            catch: () => new ImpersonationFailure({ reason: "invalidData" }),
            try: () =>
              ImpersonationHistory.make({
                auditUrl: `https://dashboard.workos.com/${encodeURIComponent(environmentId)}/users/${encodeURIComponent(userId)}/details`,
                coverage: "active",
                items: page.data.flatMap((session) => {
                  const actor = workosSessionActor(session.impersonator);
                  return actor
                    ? [
                        {
                          actor,
                          createdAt: session.createdAt,
                          endedAt: session.endedAt ?? undefined,
                          expiresAt: session.expiresAt,
                          id: session.id,
                          status: session.status,
                          userId: AuthUserId.make(session.userId),
                        },
                      ]
                    : [];
                }),
                nextCursor: page.listMetadata.after ?? undefined,
              }),
          });
        }),
    })
  );
export const impersonationLayer = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* Config.all({
      apiKey: Config.String("WORKOS_API_KEY"),
      environmentId: Config.String("WORKOS_ENVIRONMENT_ID"),
    });
    const client = new WorkOS(config.apiKey);
    return workosImpersonationLayerWith(
      {
        findUsers: async (email) =>
          await client.userManagement.listUsers({ email, limit: 20 }),
        getUser: async (id) => await client.userManagement.getUser(id),
        sessions: async (userId, after) =>
          await client.userManagement.listSessions(userId, {
            after,
            limit: 20,
          }),
      },
      config.environmentId
    );
  })
);
