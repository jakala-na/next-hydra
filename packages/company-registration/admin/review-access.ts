import { AccessTokenVerifier } from "@repo/auth-contract/access-token";
import { organizationPermissionsLayer } from "@repo/auth-contract/permissions";
import { Effect, Layer } from "effect";

import { registrationReviewerActorFromIdentityUser } from "../domain/actors";
import { AuthUserId } from "../domain/identity";
import type { RegistrationPermission } from "../permission-definitions";
import { registrationAuthorization } from "../permissions";
import {
  registrationAuthenticationUnavailable,
  registrationForbidden,
  registrationUnauthorized,
} from "../public-errors";
import {
  IdentityUsers,
  isRecoverableIdentityUserLookupFailure,
} from "../services/identity-users";
import { RegistrationReviewAccess } from "../services/registration-review-access";

/** Standalone Admin: verifies its identity-provider token and organization grants. */
export const organizationRegistrationReviewAccessLayer = Layer.effect(
  RegistrationReviewAccess,
  Effect.gen(function* organizationRegistrationReviewAccessLayer() {
    const verifier = yield* AccessTokenVerifier;
    const identities = yield* IdentityUsers;
    const checkPermission = Effect.fn(
      "OrganizationRegistrationReviewAccess.checkPermission"
    )(function* checkPermission(
      token: string,
      permission: RegistrationPermission
    ) {
      const verified = yield* verifier.verify(token).pipe(
        Effect.catchTags({
          AccessTokenInvalid: () => Effect.fail(registrationUnauthorized()),
          AccessTokenVerificationFailure: (error) =>
            error.reason === "unavailable"
              ? Effect.fail(registrationAuthenticationUnavailable())
              : Effect.die(error),
        })
      );
      const allowed = yield* registrationAuthorization.has(permission).pipe(
        Effect.provide(organizationPermissionsLayer(verified)),
        Effect.mapError(() => registrationAuthenticationUnavailable())
      );
      if (!allowed) {
        return yield* Effect.fail(registrationForbidden());
      }
      return verified;
    });
    return RegistrationReviewAccess.of({
      check: (token, permission) =>
        checkPermission(token, permission).pipe(Effect.asVoid),
      authorize: Effect.fn("OrganizationRegistrationReviewAccess.authorize")(
        function* authorize(token, permission) {
          const verified = yield* checkPermission(token, permission);
          const identity = yield* identities
            .getById(AuthUserId.make(verified.authUserId))
            .pipe(
              Effect.catchTags({
                IdentityUserLookupFailure: (error) =>
                  isRecoverableIdentityUserLookupFailure(error)
                    ? Effect.fail(registrationAuthenticationUnavailable())
                    : Effect.die(error),
                IdentityUserNotFound: () =>
                  Effect.fail(registrationUnauthorized()),
              })
            );
          return registrationReviewerActorFromIdentityUser(identity);
        }
      ),
    });
  })
);
