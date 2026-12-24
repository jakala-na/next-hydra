import { AuthUserId } from "@repo/auth-contract/access-token";
import { ImpersonationFailure } from "@repo/auth-contract/impersonation";
import { ImpersonationAuthentication } from "@repo/auth-contract/impersonation-http";
import { Permissions } from "@repo/auth-contract/permissions";
import { Effect, Layer } from "effect";

import {
  MerchantCenterExchange,
  merchantCenterExchangeLayer,
  merchantCenterExchangeLayerFrom,
} from "./exchange";
import type { MerchantCenterExchangeOptions } from "./exchange";
import { impersonationPermissionChecker } from "./impersonation-permissions";

const impersonationAuthenticationLayer = Layer.effect(
  ImpersonationAuthentication,
  Effect.gen(function* () {
    const exchange = yield* MerchantCenterExchange;
    return ImpersonationAuthentication.of({
      authenticate: Effect.fn("MerchantCenterImpersonation.authenticate")(
        function* ({ bearer }) {
          const principal = yield* exchange
            .authenticate(bearer)
            .pipe(
              Effect.mapError(
                (error) => new ImpersonationFailure({ reason: error.reason })
              )
            );
          const native = impersonationPermissionChecker(
            exchange.entryPoint,
            principal.grants.map((name) => ({ name, value: true }))
          );
          const permissions = yield* Permissions.pipe(
            Effect.provide(
              Permissions.layerWith(
                {
                  authUserId: AuthUserId.make(
                    `merchant-center:${principal.issuer}:${principal.subject}`
                  ),
                  scope: {
                    id: principal.projectKey,
                    type: "commercetools-project",
                  },
                },
                {
                  has: (_context, permission) =>
                    Effect.succeed(
                      (permission === "impersonation.read" ||
                        permission === "impersonation.start") &&
                        native.has(permission)
                    ),
                }
              )
            )
          );
          return {
            actor: { issuer: principal.issuer, subject: principal.subject },
            permissions,
          };
        }
      ),
    });
  })
);
export const merchantCenterImpersonationAuthenticationLayerFrom = (
  options: MerchantCenterExchangeOptions
) =>
  impersonationAuthenticationLayer.pipe(
    Layer.provide(merchantCenterExchangeLayerFrom(options))
  );
export const merchantCenterImpersonationAuthenticationLayer =
  impersonationAuthenticationLayer.pipe(
    Layer.provide(merchantCenterExchangeLayer)
  );
