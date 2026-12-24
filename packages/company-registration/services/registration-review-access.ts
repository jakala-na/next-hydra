import { Context } from "effect";
import type { Effect } from "effect";

import type { RegistrationReviewerActor } from "../domain/actors";
import type { RegistrationPermission } from "../permission-definitions";
import type {
  RegistrationApiAuthenticationUnavailable,
  RegistrationApiForbidden,
  RegistrationApiUnauthorized,
} from "../public-errors";

export type RegistrationReviewAccessError =
  | RegistrationApiAuthenticationUnavailable
  | RegistrationApiForbidden
  | RegistrationApiUnauthorized;

/** Verifies the reviewer's identity and authority using the host's selected adapter. */
export class RegistrationReviewAccess extends Context.Service<
  RegistrationReviewAccess,
  {
    readonly check: (
      token: string,
      permission: RegistrationPermission
    ) => Effect.Effect<void, RegistrationReviewAccessError>;
    readonly authorize: (
      token: string,
      permission: RegistrationPermission
    ) => Effect.Effect<
      RegistrationReviewerActor,
      RegistrationReviewAccessError
    >;
  }
>()("@repo/company-registration/RegistrationReviewAccess") {}
