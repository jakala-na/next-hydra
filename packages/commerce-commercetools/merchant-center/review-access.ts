import { AuthUserId as PermissionUserId } from "@repo/auth-contract/access-token";
import { Permissions } from "@repo/auth-contract/permissions";
import { RegistrationReviewerActor } from "@repo/company-registration/domain/actors";
import { AuthUserId } from "@repo/company-registration/domain/identity";
import type { RegistrationPermission } from "@repo/company-registration/permission-definitions";
import { registrationAuthorization } from "@repo/company-registration/permissions";
import {
  registrationAuthenticationUnavailable,
  registrationForbidden,
  registrationUnauthorized,
} from "@repo/company-registration/public-errors";
import { RegistrationReviewAccess } from "@repo/company-registration/services/registration-review-access";
import { Effect, Layer } from "effect";

import {
  MerchantCenterExchange,
  merchantCenterExchangeLayer,
  merchantCenterExchangeLayerFrom,
} from "./exchange";
import type { MerchantCenterExchangeOptions } from "./exchange";
import { registrationPermissionChecker } from "./registration-permissions";

export type MerchantCenterReviewAccessOptions = MerchantCenterExchangeOptions;
const registrationReviewAccessLayer = Layer.effect(
  RegistrationReviewAccess,
  Effect.gen(function* () {
    const exchange = yield* MerchantCenterExchange;
    const checkPermission = Effect.fn(
      "MerchantCenterRegistrationReviewAccess.checkPermission"
    )(function* checkPermission(
      token: string,
      permission: RegistrationPermission
    ) {
      const principal = yield* exchange.authenticate(token).pipe(
        Effect.mapError((error) =>
          ({
            unauthorized: registrationUnauthorized,
            forbidden: registrationForbidden,
            unavailable: registrationAuthenticationUnavailable,
          })[error.reason]()
        )
      );
      const native = registrationPermissionChecker(
        exchange.entryPoint,
        principal.grants.map((name) => ({ name, value: true }))
      );
      const authUserId = PermissionUserId.make(
        `merchant-center:${principal.issuer}:${principal.subject}`
      );
      const allowed = yield* registrationAuthorization.has(permission).pipe(
        Effect.provide(
          Permissions.layerWith(
            {
              authUserId,
              scope: {
                id: principal.projectKey,
                type: "commercetools-project",
              },
            },
            {
              has: (_context, action) =>
                Effect.succeed(action === permission && native.has(permission)),
            }
          )
        ),
        Effect.mapError(() => registrationAuthenticationUnavailable())
      );
      if (!allowed) {
        return yield* Effect.fail(registrationForbidden());
      }
      return { authUserId, subject: principal.subject };
    });
    return RegistrationReviewAccess.of({
      check: (token, permission) =>
        checkPermission(token, permission).pipe(Effect.asVoid),
      authorize: Effect.fn("MerchantCenterRegistrationReviewAccess.authorize")(
        function* authorize(token, permission) {
          const { authUserId, subject } = yield* checkPermission(
            token,
            permission
          );
          return new RegistrationReviewerActor({
            actorType: "registration_reviewer",
            authUserId: AuthUserId.make(authUserId),
            name: `Merchant Center user ${subject}`,
          });
        }
      ),
    });
  })
);
export const merchantCenterReviewAccessLayerFrom = (
  options: MerchantCenterReviewAccessOptions
) =>
  registrationReviewAccessLayer.pipe(
    Layer.provide(merchantCenterExchangeLayerFrom(options))
  );
export const merchantCenterRegistrationReviewAccessLayer =
  registrationReviewAccessLayer.pipe(
    Layer.provide(merchantCenterExchangeLayer)
  );
