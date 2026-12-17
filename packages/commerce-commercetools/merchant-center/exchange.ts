import { Clock, Config, Context, Effect, Layer, Schema } from "effect";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { JWTPayload } from "jose";

import { cloudHosts } from "./clouds";

export interface MerchantCenterExchangeOptions {
  readonly issuer: string;
  readonly audience: string;
  readonly projectKey: string;
  readonly entryPoint: string;
  readonly verify: (token: string) => Promise<JWTPayload>;
}

const ExchangeClaims = Schema.Struct({
  aud: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  exp: Schema.Finite,
  iss: Schema.String,
  sub: Schema.NonEmptyString,
  type: Schema.Literal("exchange"),
});
const JoseErrorCode = Schema.Struct({ code: Schema.String });

export class MerchantCenterAuthenticationFailure extends Schema.TaggedError<MerchantCenterAuthenticationFailure>()(
  "MerchantCenterAuthenticationFailure",
  { reason: Schema.Literals(["unauthorized", "forbidden", "unavailable"]) }
) {}
export interface MerchantCenterPrincipal {
  readonly issuer: string;
  readonly subject: string;
  readonly projectKey: string;
  readonly grants: readonly string[];
}
export class MerchantCenterExchange extends Context.Service<
  MerchantCenterExchange,
  {
    readonly entryPoint: string;
    readonly authenticate: (
      token: string
    ) => Effect.Effect<
      MerchantCenterPrincipal,
      MerchantCenterAuthenticationFailure
    >;
  }
>()("@repo/commerce-commercetools/MerchantCenterExchange") {}

export const merchantCenterExchangeLayerFrom = (
  options: MerchantCenterExchangeOptions
) =>
  Layer.succeed(
    MerchantCenterExchange,
    MerchantCenterExchange.of({
      authenticate: Effect.fn("MerchantCenterExchange.authenticate")(
        function* (token) {
          const claims = yield* Effect.tryPromise({
            try: async () => await options.verify(token),
            catch: (cause) => {
              const code = Schema.is(JoseErrorCode)(cause) ? cause.code : "";
              const invalid =
                code.startsWith("ERR_JWT_") ||
                code.startsWith("ERR_JWS_") ||
                code === "ERR_JWKS_NO_MATCHING_KEY" ||
                code === "ERR_JWKS_MULTIPLE_MATCHING_KEYS";
              return new MerchantCenterAuthenticationFailure({
                reason: invalid ? "unauthorized" : "unavailable",
              });
            },
          });
          if (!Schema.is(ExchangeClaims)(claims)) {
            return yield* new MerchantCenterAuthenticationFailure({
              reason: "unauthorized",
            });
          }
          const now = yield* Clock.currentTimeMillis;
          const audiences = Array.isArray(claims.aud)
            ? claims.aud
            : [claims.aud];
          if (
            claims.iss !== options.issuer ||
            !audiences.includes(options.audience) ||
            claims.exp * 1000 <= now
          ) {
            return yield* new MerchantCenterAuthenticationFailure({
              reason: "unauthorized",
            });
          }
          const projectKey = claims[`${options.issuer}/claims/project_key`];
          const grants = claims[`${options.issuer}/claims/user_permissions`];
          if (
            projectKey !== options.projectKey ||
            !Schema.is(Schema.Array(Schema.String))(grants)
          ) {
            return yield* new MerchantCenterAuthenticationFailure({
              reason: "forbidden",
            });
          }
          return {
            issuer: claims.iss,
            subject: claims.sub,
            projectKey,
            grants,
          };
        }
      ),
      entryPoint: options.entryPoint,
    })
  );

export const merchantCenterExchangeLayer = Layer.unwrap(
  Effect.gen(function* merchantCenterExchangeLayer() {
    const cloud = yield* Config.String("MERCHANT_CENTER_CLOUD").pipe(
      Config.withDefault("gcp-us")
    );
    const region = Object.entries(cloudHosts).find(
      ([key]) => key === cloud
    )?.[1];
    if (!region) {
      return yield* Effect.die(new Error("Unsupported Merchant Center cloud."));
    }
    const audienceInput = yield* Config.String("NEXT_PUBLIC_API_URL");
    const audience = new URL(audienceInput).origin;
    if (
      !audience.startsWith("https://") ||
      audienceInput.replace(/\/$/u, "") !== audience
    ) {
      return yield* Effect.die(
        new Error(
          "NEXT_PUBLIC_API_URL must be the public HTTPS API app origin."
        )
      );
    }
    const projectKey = yield* Config.String("COMMERCETOOLS_PROJECT_KEY");
    const entryPoint = yield* Config.String("MERCHANT_CENTER_ENTRY_POINT").pipe(
      Config.withDefault("admin")
    );
    const issuer = `https://mc-api.${region}.commercetools.com`;
    const keys = createRemoteJWKSet(
      new URL(`${issuer}/.well-known/jwks.json`),
      { cacheMaxAge: 300_000, timeoutDuration: 5000 }
    );
    return merchantCenterExchangeLayerFrom({
      audience,
      entryPoint,
      issuer,
      projectKey,
      verify: async (token) => {
        // Native exchange tokens can omit iat; expiration is still mandatory.
        const verified = await jwtVerify(token, keys, {
          algorithms: ["RS256"],
          audience,
          issuer,
          requiredClaims: ["sub", "exp"],
        });
        return verified.payload;
      },
    });
  })
);
