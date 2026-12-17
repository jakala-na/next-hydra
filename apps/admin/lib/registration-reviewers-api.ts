import { AuthUserId } from "@repo/auth-contract/access-token";
import { organizationPermissionsLayer } from "@repo/auth-contract/permissions";
import type {
  ApproveRegistrationInput,
  RegistrationDecisionSuccess,
} from "@repo/company-registration/components/admin/registration-view-models";
import { REGISTRATION_DECIDE_PERMISSION } from "@repo/company-registration/http/registration-api";
import { registrationAuthorization } from "@repo/company-registration/permissions";
import type { RegistrationDecisionPublicError } from "@repo/company-registration/public-errors";
import {
  registrationForbidden,
  registrationAuthenticationUnavailable,
  registrationUnauthorized,
} from "@repo/company-registration/public-errors";
import { Context, Effect, Layer, Redacted } from "effect";

import type { CurrentAuthSnapshot } from "./current-auth-api";

export type AdminDecisionInput = ApproveRegistrationInput & {
  readonly decision: "approved" | "rejected";
};

export type RegistrationDecision = typeof RegistrationDecisionSuccess.Type;

export type DecideRegistration = (
  input: AdminDecisionInput,
  accessToken: string
) => Effect.Effect<RegistrationDecision, RegistrationDecisionPublicError>;

export class RegistrationReviewers extends Context.Service<
  RegistrationReviewers,
  {
    readonly decide: (
      input: AdminDecisionInput
    ) => Effect.Effect<RegistrationDecision, RegistrationDecisionPublicError>;
  }
>()("@repo/admin/RegistrationReviewers") {}

export const registrationReviewersLayerFrom = (
  session: CurrentAuthSnapshot,
  decide: DecideRegistration
): Layer.Layer<
  RegistrationReviewers,
  | ReturnType<typeof registrationUnauthorized>
  | ReturnType<typeof registrationForbidden>
  | ReturnType<typeof registrationAuthenticationUnavailable>
> =>
  Layer.effect(
    RegistrationReviewers,
    Effect.gen(function* () {
      if (session.userId === undefined || session.accessToken === undefined) {
        return yield* Effect.fail(registrationUnauthorized());
      }

      const allowed = yield* registrationAuthorization
        .has(REGISTRATION_DECIDE_PERMISSION)
        .pipe(
          Effect.provide(
            organizationPermissionsLayer({
              authUserId: AuthUserId.make(session.userId),
              organizationId: session.organizationId,
              permissions: session.permissions,
            })
          ),
          Effect.tapError((error) =>
            Effect.logError(error.message, error.cause)
          ),
          Effect.mapError(() => registrationAuthenticationUnavailable())
        );
      if (!allowed) {
        return yield* Effect.fail(registrationForbidden());
      }

      const { accessToken } = session;

      return RegistrationReviewers.of({
        decide: (input) => decide(input, Redacted.value(accessToken)),
      });
    })
  );
