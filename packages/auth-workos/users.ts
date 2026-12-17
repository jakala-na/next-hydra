import { AuthUser } from "@repo/auth-contract/session";
import { AuthUsers, AuthUserLookupFailure } from "@repo/auth-contract/users";
import { hasTransientTransportCode } from "@repo/errors/transport";
import { WorkOS } from "@workos-inc/node";
import { Config, Effect, Layer, Schema } from "effect";

const User = Schema.Struct({
  email: Schema.NonEmptyString,
  emailVerified: Schema.Boolean,
  firstName: Schema.NullOr(Schema.String),
  id: Schema.NonEmptyString,
  lastName: Schema.NullOr(Schema.String),
  profilePictureUrl: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
const HttpFailure = Schema.Struct({ status: Schema.Int });

export type WorkOSAuthUser = typeof User.Type;

export const authUsersLayerWith = (
  getUser: (id: string) => Promise<WorkOSAuthUser>
) =>
  Layer.succeed(AuthUsers, {
    getById: (id) =>
      Effect.tryPromise({
        catch: (cause) => {
          const status = Schema.decodeUnknownOption(HttpFailure)(cause);
          const httpStatus =
            status._tag === "Some" ? status.value.status : undefined;
          if (httpStatus === 404) {
            return new AuthUserLookupFailure({ reason: "notFound" });
          }
          if (
            hasTransientTransportCode(cause) ||
            httpStatus === 429 ||
            (httpStatus !== undefined && httpStatus >= 500)
          ) {
            return new AuthUserLookupFailure({ reason: "unavailable" });
          }
          return new AuthUserLookupFailure({ reason: "unexpectedResponse" });
        },
        try: async () => await getUser(id),
      }).pipe(
        Effect.flatMap((value) =>
          Schema.decodeEffect(User)(value).pipe(
            Effect.mapError(
              () => new AuthUserLookupFailure({ reason: "unexpectedResponse" })
            ),
            Effect.flatMap((user) =>
              user.id === id
                ? Effect.succeed({
                    emailVerified: user.emailVerified,
                    user: new AuthUser({
                      ...user,
                      profilePictureUrl: user.profilePictureUrl ?? null,
                    }),
                  })
                : Effect.fail(
                    new AuthUserLookupFailure({ reason: "unexpectedResponse" })
                  )
            )
          )
        )
      ),
  });

export const authUsersLayer = Layer.unwrap(
  Effect.gen(function* () {
    const apiKey = yield* Config.String("WORKOS_API_KEY");
    const client = new WorkOS(apiKey);
    return authUsersLayerWith(
      async (id) => await client.userManagement.getUser(id)
    );
  })
);
