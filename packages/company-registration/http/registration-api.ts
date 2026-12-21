import {
  CompanyPurchasingPolicy,
  CompanyPurchasingPolicyKey,
} from "@repo/commerce-core/domain/company-purchasing-policy";
import { StoreKey } from "@repo/commerce-core/store";
import { InputInvalid } from "@repo/errors";
import { UnexpectedHttpErrors } from "@repo/errors/http";
import { locales } from "@repo/i18n/config";
import { Context, Redacted, Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  HttpApiSecurity,
  OpenApi,
} from "effect/http-api";

import type { RegistrationReviewerActor } from "../domain/actors";
import {
  AddressLine,
  City,
  CompanyName,
  CountryCode,
  Email,
  InvitationId,
  PersonName,
  PhoneNumber,
  PostalCode,
  Region,
  RegistrationId,
  VatId,
} from "../domain/identity";
import {
  CompanyAddress,
  CompanyRegistrationDetails,
  RegistrationStatus,
} from "../domain/registration";
import type { Registration } from "../domain/registration";
import { RegistrationIntakeValidationReason } from "../domain/registration-intake-validation";
import {
  PublicRegistrationTransitionConflict,
  RegistrationAlreadyApproved,
  RegistrationAlreadyApprovedFailure,
  RegistrationAlreadyRejected,
  RegistrationAlreadyRejectedFailure,
  RegistrationApiAuthenticationUnavailable,
  RegistrationApiError,
  RegistrationApiErrorFailure,
  RegistrationApiForbidden,
  RegistrationApiUnauthorized,
  RegistrationApiValidationError,
  RegistrationDecisionAlreadyProcessing,
  RegistrationDecisionAlreadyProcessingFailure,
  RegistrationDecisionOutcomeUnknown,
  RegistrationSubmissionOutcomeUnknown,
  RegistrationTransitionConflictFailure,
  PublicInvitationConflict,
  PublicInvitationConflictFailure,
  PublicInvitationExpired,
  PublicInvitationExpiredFailure,
  PublicInvitationNotFound,
  PublicInvitationNotFoundFailure,
  PublicRegistrationConcurrentModification,
  PublicRegistrationConcurrentModificationFailure,
  PublicRegistrationNotFound,
  PublicRegistrationNotFoundFailure,
  PublicRegistrationOnboardingTransitionConflict,
  PublicRegistrationOnboardingTransitionConflictFailure,
  PublicRegistrationQueryInvalidCursor,
  PublicRegistrationQueryInvalidCursorFailure,
  PublicRegistrationWorkflowInvitationResumeOutcomeUnknown,
  PublicRegistrationWorkflowInvitationResumeOutcomeUnknownFailure,
} from "../public-errors";
import type { InvitationRevokeError } from "../services/invitations";
import type { RegistrationQueryError } from "../services/registration-queries";
import type { RegistrationWorkflowInvitationResumeOutcomeUnknown as InternalRegistrationWorkflowInvitationResumeOutcomeUnknown } from "../services/registration-workflow";
import type {
  RegistrationCreateError,
  RegistrationDecisionTransitionError,
  RegistrationOnboardingTransitionError,
  RegistrationReadError,
} from "../services/registrations";

export {
  RegistrationAlreadyApproved,
  RegistrationAlreadyRejected,
  RegistrationApiAuthenticationUnavailable,
  RegistrationApiError,
  RegistrationApiForbidden,
  RegistrationApiUnauthorized,
  RegistrationApiValidationError,
  RegistrationDecisionAlreadyProcessing,
  RegistrationDecisionOutcomeUnknown,
  PublicRegistrationWorkflowInvitationResumeOutcomeUnknown,
  PublicInvitationConflict,
  PublicInvitationExpired,
  PublicInvitationNotFound,
  PublicRegistrationConcurrentModification,
  PublicRegistrationNotFound,
  PublicRegistrationOnboardingTransitionConflict,
  PublicRegistrationQueryInvalidCursor,
} from "../public-errors";

export {
  REGISTRATION_DECIDE_PERMISSION,
  REGISTRATION_READ_PERMISSION,
} from "../permissions";

export const RegistrationApiValidationReason =
  RegistrationIntakeValidationReason;
export type RegistrationApiValidationReason =
  typeof RegistrationApiValidationReason.Type;

export {
  DuplicateRegistrationEmail,
  InvalidRegistrationVatId,
  UnsupportedRegistrationCountry,
} from "../domain/registration-intake-validation";

export class RegistrationAddressInput extends Schema.Class<RegistrationAddressInput>(
  "RegistrationAddressInput"
)({
  additionalStreetInfo: Schema.optional(Schema.String),
  city: Schema.String,
  country: Schema.String,
  postalCode: Schema.String,
  region: Schema.optional(Schema.String),
  streetName: Schema.String,
}) {}

export class CreateRegistrationRequest extends Schema.Class<CreateRegistrationRequest>(
  "CreateRegistrationRequest"
)({
  address: RegistrationAddressInput,
  companyName: Schema.String,
  companyPhone: Schema.optional(Schema.String),
  contactFirstName: Schema.String,
  contactLastName: Schema.String,
  email: Schema.String,
  vatId: Schema.optional(Schema.String),
}) {}

export const RegistrationLocale = Schema.Literals(locales);
export type RegistrationLocale = typeof RegistrationLocale.Type;

export class CreateRegistrationResponse extends Schema.Class<CreateRegistrationResponse>(
  "CreateRegistrationResponse"
)({
  registrationId: RegistrationId,
  status: Schema.Literal("awaiting_approval"),
  storeKey: StoreKey,
}) {}

export class RegistrationDecisionRequest extends Schema.Class<RegistrationDecisionRequest>(
  "RegistrationDecisionRequest"
)({
  purchasingPolicyKey: Schema.optionalKey(CompanyPurchasingPolicyKey),
  reason: Schema.optionalKey(Schema.String),
}) {}

export class RegistrationDecisionAcceptedResponse extends Schema.Class<RegistrationDecisionAcceptedResponse>(
  "RegistrationDecisionAcceptedResponse"
)({
  registrationId: RegistrationId,
  status: Schema.Literal("approval_processing"),
}) {}

export class RegistrationInvitationRevokedResponse extends Schema.Class<RegistrationInvitationRevokedResponse>(
  "RegistrationInvitationRevokedResponse"
)({
  onboardingStatus: Schema.Literal("revoked"),
  registrationId: RegistrationId,
}) {}

export const RegistrationDecisionResponse =
  RegistrationDecisionAcceptedResponse;
export type RegistrationDecisionResponse =
  typeof RegistrationDecisionResponse.Type;

export class RegistrationDetailResponse extends Schema.Class<RegistrationDetailResponse>(
  "RegistrationDetailResponse"
)({
  actorEmail: Schema.optional(Schema.String),
  actorName: Schema.optional(Schema.String),
  address: Schema.Struct({
    additionalStreetInfo: Schema.String,
    city: Schema.String,
    country: Schema.String,
    postalCode: Schema.String,
    region: Schema.String,
    streetName: Schema.String,
  }),
  approvalReason: Schema.optional(Schema.String),
  approvedAt: Schema.optional(Schema.String),
  companyName: Schema.String,
  companyPhone: Schema.String,
  contactFirstName: Schema.String,
  contactLastName: Schema.String,
  createdAt: Schema.String,
  email: Schema.String,
  invitationId: Schema.optional(InvitationId),
  pendingDecision: Schema.optional(Schema.Literals(["approved", "rejected"])),
  purchasingPolicies: Schema.optional(Schema.Array(CompanyPurchasingPolicy)),
  purchasingPolicyKey: Schema.optional(CompanyPurchasingPolicyKey),
  registrationId: RegistrationId,
  rejectedAt: Schema.optional(Schema.String),
  status: RegistrationStatus,
  storeKey: StoreKey,
  updatedAt: Schema.String,
  vatId: Schema.String,
}) {}

export class ListRegistrationsResponse extends Schema.Class<ListRegistrationsResponse>(
  "ListRegistrationsResponse"
)({
  items: Schema.Array(RegistrationDetailResponse),
  nextCursor: Schema.optional(Schema.String),
}) {}

export class ListRegistrationsQuery extends Schema.Class<ListRegistrationsQuery>(
  "ListRegistrationsQuery"
)({
  cursor: Schema.optional(Schema.String),
  limit: Schema.optional(Schema.FiniteFromString),
  search: Schema.optional(Schema.String),
  status: Schema.optional(RegistrationStatus),
}) {}

export class RegistrationReviewerContext extends Context.Service<
  RegistrationReviewerContext,
  RegistrationReviewerActor
>()("@repo/company-registration/http/RegistrationReviewerContext") {}

export class RegistrationSchemaErrorMiddleware extends HttpApiMiddleware.Service<
  RegistrationSchemaErrorMiddleware,
  { readonly requires: never }
>()("@repo/company-registration/http/RegistrationSchemaErrorMiddleware", {
  error: InputInvalid,
}) {}

const RegistrationAccessErrors = [
  RegistrationApiAuthenticationUnavailable,
  RegistrationApiForbidden,
  RegistrationApiUnauthorized,
] as const;

export class RegistrationReadAccessMiddleware extends HttpApiMiddleware.Service<
  RegistrationReadAccessMiddleware,
  { readonly requires: never }
>()("@repo/company-registration/http/RegistrationReadAccessMiddleware", {
  error: RegistrationAccessErrors,
  security: {
    accessToken: HttpApiSecurity.bearer,
  },
}) {}

export class RegistrationDecisionAccessMiddleware extends HttpApiMiddleware.Service<
  RegistrationDecisionAccessMiddleware,
  {
    readonly provides: RegistrationReviewerContext;
    readonly requires: never;
  }
>()("@repo/company-registration/http/RegistrationDecisionAccessMiddleware", {
  error: RegistrationAccessErrors,
  security: {
    accessToken: HttpApiSecurity.bearer,
  },
}) {}

const RegistrationCreateErrors = [
  RegistrationApiError,
  RegistrationApiValidationError,
  RegistrationSubmissionOutcomeUnknown,
] as const;

const RegistrationReadErrors = [
  RegistrationApiError,
  PublicRegistrationQueryInvalidCursor,
] as const;

const RegistrationGetErrors = [
  RegistrationApiError,
  PublicRegistrationNotFound,
] as const;

const RegistrationDecisionErrors = [
  RegistrationApiError,
  RegistrationAlreadyApproved,
  RegistrationAlreadyRejected,
  PublicRegistrationConcurrentModification,
  PublicRegistrationTransitionConflict,
  RegistrationDecisionAlreadyProcessing,
  PublicRegistrationNotFound,
  RegistrationDecisionOutcomeUnknown,
] as const;

const RegistrationInvitationRevocationErrors = [
  RegistrationApiError,
  PublicInvitationConflict,
  PublicInvitationExpired,
  PublicInvitationNotFound,
  PublicRegistrationConcurrentModification,
  PublicRegistrationNotFound,
  PublicRegistrationOnboardingTransitionConflict,
  PublicRegistrationWorkflowInvitationResumeOutcomeUnknown,
] as const;

export class RegistrationSubmissionGroup extends HttpApiGroup.make(
  "registrationSubmission"
)
  .add(
    HttpApiEndpoint.post("create", "/registrations", {
      error: RegistrationCreateErrors,
      headers: {
        "x-context-locale": RegistrationLocale,
      },
      payload: CreateRegistrationRequest,
      success: CreateRegistrationResponse.pipe(HttpApiSchema.status("Created")),
    })
  )
  .middleware(RegistrationSchemaErrorMiddleware)
  .annotateMerge(OpenApi.annotations({ title: "Company registration" })) {}

export class RegistrationReviewGroup extends HttpApiGroup.make("registrations")
  .add(
    HttpApiEndpoint.get("list", "/registrations", {
      error: RegistrationReadErrors,
      query: ListRegistrationsQuery,
      success: ListRegistrationsResponse,
    }).middleware(RegistrationReadAccessMiddleware),
    HttpApiEndpoint.get("get", "/registrations/:registrationId", {
      error: RegistrationGetErrors,
      params: {
        registrationId: RegistrationId,
      },
      success: RegistrationDetailResponse,
    }).middleware(RegistrationReadAccessMiddleware),
    HttpApiEndpoint.post("approve", "/registrations/:registrationId/approve", {
      error: RegistrationDecisionErrors,
      params: {
        registrationId: RegistrationId,
      },
      payload: RegistrationDecisionRequest,
      success: RegistrationDecisionAcceptedResponse,
    }).middleware(RegistrationDecisionAccessMiddleware),
    HttpApiEndpoint.post("reject", "/registrations/:registrationId/reject", {
      error: RegistrationDecisionErrors,
      params: {
        registrationId: RegistrationId,
      },
      payload: RegistrationDecisionRequest,
      success: RegistrationDecisionAcceptedResponse,
    }).middleware(RegistrationDecisionAccessMiddleware),
    HttpApiEndpoint.post(
      "revokeInvitation",
      "/registrations/:registrationId/invitation/revoke",
      {
        error: RegistrationInvitationRevocationErrors,
        params: {
          registrationId: RegistrationId,
        },
        success: RegistrationInvitationRevokedResponse,
      }
    ).middleware(RegistrationDecisionAccessMiddleware)
  )
  .middleware(RegistrationSchemaErrorMiddleware)
  .annotateMerge(OpenApi.annotations({ title: "Registration review" })) {}

export class RegistrationSubmissionApi extends HttpApi.make(
  "registration-submission"
)
  .add(RegistrationSubmissionGroup)
  .middleware(UnexpectedHttpErrors)
  .prefix("/api/storefront") {}

export class RegistrationReviewApi extends HttpApi.make("registration-review")
  .add(RegistrationReviewGroup)
  .middleware(UnexpectedHttpErrors)
  .prefix("/api/admin") {}

export const toCompanyRegistrationDetails = (
  input: CreateRegistrationRequest
) =>
  new CompanyRegistrationDetails({
    companyName: CompanyName.make(input.companyName),
    ...(input.companyPhone === undefined || input.companyPhone === ""
      ? {}
      : {
          companyPhone: Redacted.make(PhoneNumber.make(input.companyPhone), {
            label: "companyPhone",
          }),
        }),
    ...(input.vatId === undefined || input.vatId === ""
      ? {}
      : {
          vatId: Redacted.make(VatId.make(input.vatId), {
            label: "vatId",
          }),
        }),
    address: new CompanyAddress({
      streetName: Redacted.make(AddressLine.make(input.address.streetName), {
        label: "addressLine",
      }),
      ...(input.address.additionalStreetInfo === undefined ||
      input.address.additionalStreetInfo === ""
        ? {}
        : {
            additionalStreetInfo: Redacted.make(
              AddressLine.make(input.address.additionalStreetInfo),
              { label: "addressLine" }
            ),
          }),
      city: Redacted.make(City.make(input.address.city), { label: "city" }),
      postalCode: Redacted.make(PostalCode.make(input.address.postalCode), {
        label: "postalCode",
      }),
      ...(input.address.region === undefined || input.address.region === ""
        ? {}
        : {
            region: Redacted.make(Region.make(input.address.region), {
              label: "region",
            }),
          }),
      country: CountryCode.make(input.address.country),
    }),
    contactFirstName: Redacted.make(PersonName.make(input.contactFirstName), {
      label: "personName",
    }),
    contactLastName: Redacted.make(PersonName.make(input.contactLastName), {
      label: "personName",
    }),
    email: Redacted.make(Email.make(input.email), { label: "email" }),
  });

const reviewerEmail = (actor: RegistrationReviewerActor) =>
  actor.email === undefined ? undefined : String(Redacted.value(actor.email));

const decisionFields = (
  registration: Extract<Registration, { status: "approved" | "rejected" }>
) => {
  const decidedAt = registration.decision.decidedAt.toISOString();

  return {
    actorEmail: reviewerEmail(registration.decision.actor),
    actorName: registration.decision.actor.name,
    ...(registration.decision.decision === "approved" &&
    registration.decision.purchasingPolicyKey !== undefined
      ? { purchasingPolicyKey: registration.decision.purchasingPolicyKey }
      : {}),
    ...(registration.decision.reason
      ? { approvalReason: registration.decision.reason }
      : {}),
    ...(registration.decision.decision === "approved"
      ? { approvedAt: decidedAt }
      : { rejectedAt: decidedAt }),
  };
};

export const toRegistrationDetailResponse = (
  registration: Registration,
  purchasingPolicies?: RegistrationDetailResponse["purchasingPolicies"]
): RegistrationDetailResponse => {
  const { details } = registration;

  return new RegistrationDetailResponse({
    address: {
      additionalStreetInfo: details.address.additionalStreetInfo
        ? Redacted.value(details.address.additionalStreetInfo)
        : "",
      city: Redacted.value(details.address.city),
      country: String(details.address.country),
      postalCode: Redacted.value(details.address.postalCode),
      region: details.address.region
        ? Redacted.value(details.address.region)
        : "",
      streetName: Redacted.value(details.address.streetName),
    },
    companyName: String(details.companyName),
    companyPhone: details.companyPhone
      ? Redacted.value(details.companyPhone)
      : "",
    contactFirstName: Redacted.value(details.contactFirstName),
    contactLastName: Redacted.value(details.contactLastName),
    email: Redacted.value(details.email),
    purchasingPolicies,
    registrationId: registration.id,
    status: registration.status,
    storeKey: registration.storeKey,
    vatId: details.vatId ? Redacted.value(details.vatId) : "",
    ...(registration._tag === "ApprovedRegistration"
      ? {
          invitationId: registration.invitationId,
          ...decisionFields(registration),
        }
      : {}),
    ...(registration._tag === "RejectedRegistration"
      ? decisionFields(registration)
      : {}),
    createdAt: registration.createdAt.toISOString(),
    pendingDecision:
      registration._tag === "ApprovalProcessingRegistration"
        ? registration.decision.decision
        : undefined,
    updatedAt: registration.updatedAt.toISOString(),
  });
};

const internalRegistrationError = () =>
  RegistrationApiErrorFailure.make({
    message: "The registration service is temporarily unavailable.",
  });

export const toRegistrationCreateApiError = (
  error: Exclude<
    RegistrationCreateError,
    { readonly _tag: "RegistrationIntakeValidationError" }
  >
): RegistrationApiError => {
  if (error.reason !== "unavailable") {
    throw error;
  }

  return internalRegistrationError();
};

export const toRegistrationReadApiError = (
  error: RegistrationReadError
): PublicRegistrationNotFound | RegistrationApiError => {
  switch (error._tag) {
    case "RegistrationNotFound": {
      return PublicRegistrationNotFoundFailure.make({ message: error.message });
    }
    case "RegistrationPersistenceFailure": {
      if (error.reason !== "unavailable") {
        throw error;
      }
      return internalRegistrationError();
    }
    default: {
      return error satisfies never;
    }
  }
};

export const toRegistrationQueryApiError = (
  error: RegistrationQueryError
): PublicRegistrationQueryInvalidCursor | RegistrationApiError => {
  switch (error._tag) {
    case "RegistrationQueryInvalidCursor": {
      return PublicRegistrationQueryInvalidCursorFailure.make({
        message: "The registration cursor is invalid.",
      });
    }
    case "RegistrationQueryFailure": {
      if (error.reason !== "unavailable") {
        throw error;
      }
      return internalRegistrationError();
    }
    default: {
      return error satisfies never;
    }
  }
};

export const toRegistrationTransitionApiError = (
  error: RegistrationDecisionTransitionError
):
  | RegistrationAlreadyApproved
  | RegistrationAlreadyRejected
  | PublicRegistrationConcurrentModification
  | RegistrationApiError
  | PublicRegistrationNotFound
  | RegistrationDecisionAlreadyProcessing
  | PublicRegistrationTransitionConflict => {
  switch (error._tag) {
    case "RegistrationNotFound": {
      return PublicRegistrationNotFoundFailure.make({ message: error.message });
    }
    case "RegistrationConcurrentModification": {
      return PublicRegistrationConcurrentModificationFailure.make({
        message: error.message,
      });
    }
    case "RegistrationTransitionConflict": {
      switch (error.currentState) {
        case "ApprovedRegistration": {
          return RegistrationAlreadyApprovedFailure.make({
            message: error.message,
          });
        }
        case "RejectedRegistration": {
          return RegistrationAlreadyRejectedFailure.make({
            message: error.message,
          });
        }
        case "ApprovalProcessingRegistration": {
          return RegistrationDecisionAlreadyProcessingFailure.make({
            message: error.message,
          });
        }
        default: {
          return RegistrationTransitionConflictFailure.make({
            message: error.message,
          });
        }
      }
    }
    case "RegistrationPersistenceFailure": {
      if (error.reason !== "unavailable") {
        throw error;
      }
      return internalRegistrationError();
    }
    default: {
      return error satisfies never;
    }
  }
};

export const toRegistrationInvitationRevocationApiError = (
  error:
    | InvitationRevokeError
    | RegistrationReadError
    | RegistrationOnboardingTransitionError
    | InternalRegistrationWorkflowInvitationResumeOutcomeUnknown
):
  | PublicRegistrationConcurrentModification
  | RegistrationApiError
  | PublicInvitationConflict
  | PublicInvitationExpired
  | PublicInvitationNotFound
  | PublicRegistrationNotFound
  | PublicRegistrationOnboardingTransitionConflict
  | PublicRegistrationWorkflowInvitationResumeOutcomeUnknown => {
  switch (error._tag) {
    case "InvitationExpired": {
      return PublicInvitationExpiredFailure.make({
        expiredAt: error.expiredAt.toISOString(),
        invitationId: InvitationId.make(error.invitationId),
        message: error.message,
      });
    }
    case "InvitationNotFound": {
      return PublicInvitationNotFoundFailure.make({
        invitationId: InvitationId.make(error.invitationId),
        message: error.message,
      });
    }
    case "InvitationConflict": {
      return PublicInvitationConflictFailure.make({
        message: error.message,
      });
    }
    case "InvitationProviderFailure": {
      return internalRegistrationError();
    }
    case "RegistrationWorkflowInvitationResumeOutcomeUnknown": {
      return PublicRegistrationWorkflowInvitationResumeOutcomeUnknownFailure.make(
        {
          invitationId: error.invitationId,
          message: error.message,
        }
      );
    }
    case "RegistrationConcurrentModification":
    case "RegistrationNotFound": {
      return error._tag === "RegistrationConcurrentModification"
        ? PublicRegistrationConcurrentModificationFailure.make({
            message: error.message,
          })
        : PublicRegistrationNotFoundFailure.make({ message: error.message });
    }
    case "RegistrationOnboardingTransitionConflict": {
      return PublicRegistrationOnboardingTransitionConflictFailure.make({
        attemptedStatus: error.attemptedStatus,
        currentState: error.currentState,
        message: error.message,
        registrationId: error.registrationId,
      });
    }
    case "RegistrationPersistenceFailure": {
      if (error.reason !== "unavailable") {
        throw error;
      }
      return internalRegistrationError();
    }
    default: {
      return error satisfies never;
    }
  }
};

export const toRegistrationInternalApiError = internalRegistrationError;
