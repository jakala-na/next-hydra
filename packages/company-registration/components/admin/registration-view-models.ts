import { makeActionResultSchema } from "@repo/actions";
import { CompanyPurchasingPolicyKey } from "@repo/commerce-core/domain/company-purchasing-policy";
import type { CompanyPurchasingPolicy } from "@repo/commerce-core/domain/company-purchasing-policy";
import { Redacted, Schema } from "effect";

import { RegistrationId } from "../../domain/identity";
import type {
  ApprovedRegistration,
  Registration,
} from "../../domain/registration";
import { RegistrationDecisionPublicError } from "../../public-errors";
import { REGISTRATION_FIELD_LIMITS } from "../registration-form-schema";
import type { RegistrationDetailStatus } from "./registration-lifecycle";

export type RegistrationDetailView = {
  readonly purchasingPolicyKey?: CompanyPurchasingPolicyKey;
  readonly purchasingPolicies?: readonly CompanyPurchasingPolicy[];
  readonly pendingDecision?: "approved" | "rejected" | undefined;
  readonly registrationId: string;
  readonly status: RegistrationDetailStatus;
  readonly companyName: string;
  readonly companyPhone: string;
  readonly vatId: string;
  readonly contactFirstName: string;
  readonly contactLastName: string;
  readonly email: string;
  readonly address: {
    readonly streetName: string;
    readonly additionalStreetInfo: string;
    readonly postalCode: string;
    readonly city: string;
    readonly region: string;
    readonly country: string;
  };
  readonly invitationId?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly approvedAt?: string;
  readonly rejectedAt?: string;
  readonly approvalReason?: string;
  readonly actorEmail?: string | undefined;
  readonly actorName?: string;
};

export const DecisionFormSchema = Schema.Struct({
  purchasingPolicyKey: Schema.optional(Schema.String),
  reason: Schema.Trim.pipe(
    Schema.check(
      Schema.isMaxLength(REGISTRATION_FIELD_LIMITS.approvalReason, {
        message: `Keep the reason under ${REGISTRATION_FIELD_LIMITS.approvalReason} characters.`,
      })
    )
  ),
});

export type DecisionFormValues = typeof DecisionFormSchema.Type;

const RegistrationDecisionInput = Schema.Struct({
  reason: Schema.optional(DecisionFormSchema.fields.reason),
  registrationId: RegistrationId,
});

export const ApproveRegistrationInputSchema =
  RegistrationDecisionInput.mapFields((fields) => ({
    ...fields,
    purchasingPolicyKey: Schema.optional(CompanyPurchasingPolicyKey),
  }));
export type ApproveRegistrationInput =
  typeof ApproveRegistrationInputSchema.Encoded;
export const RejectRegistrationInputSchema = RegistrationDecisionInput;
export type RejectRegistrationInput =
  typeof RejectRegistrationInputSchema.Encoded;

export const RegistrationDecisionSuccess = Schema.Struct({
  registrationId: RegistrationId,
  registrationStatus: Schema.Literal("approval_processing"),
});

export const RegistrationDecisionActionError = RegistrationDecisionPublicError;
export type RegistrationDecisionActionError =
  typeof RegistrationDecisionActionError.Type;

export const RegistrationDecisionResult = makeActionResultSchema(
  RegistrationDecisionSuccess,
  RegistrationDecisionActionError
);
export type RegistrationDecisionResult =
  typeof RegistrationDecisionResult.Encoded;
export type RegistrationDecisionActionFailure = Extract<
  RegistrationDecisionResult,
  { readonly _tag: "Failure" }
>["failure"];

const decisionFields = (
  registration:
    | ApprovedRegistration
    | Extract<Registration, { status: "rejected" }>
) => {
  const { decision } = registration;
  const decidedAt = decision.decidedAt.toISOString();

  return {
    actorEmail:
      decision.actor.email === undefined
        ? undefined
        : String(Redacted.value(decision.actor.email)),
    actorName: decision.actor.name,
    ...(decision.reason ? { approvalReason: decision.reason } : {}),
    ...(decision.decision === "approved"
      ? { approvedAt: decidedAt }
      : { rejectedAt: decidedAt }),
  };
};

export const toRegistrationDetailView = (
  registration: Registration
): RegistrationDetailView => {
  const { details } = registration;

  return {
    registrationId: String(registration.id),
    status: registration.status,
    companyName: String(details.companyName),
    companyPhone: details.companyPhone
      ? Redacted.value(details.companyPhone)
      : "",
    vatId: details.vatId ? Redacted.value(details.vatId) : "",
    contactFirstName: Redacted.value(details.contactFirstName),
    contactLastName: Redacted.value(details.contactLastName),
    email: Redacted.value(details.email),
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
    ...(registration._tag === "ApprovedRegistration"
      ? {
          invitationId: String(registration.invitationId),
          ...decisionFields(registration),
        }
      : {}),
    ...(registration._tag === "RejectedRegistration"
      ? decisionFields(registration)
      : {}),
    pendingDecision:
      registration._tag === "ApprovalProcessingRegistration"
        ? registration.decision.decision
        : undefined,
    createdAt: registration.createdAt.toISOString(),
    updatedAt: registration.updatedAt.toISOString(),
  };
};

export {
  canDecideRegistration,
  getRegistrationDecisionUnavailableMessage,
  registrationStatusLabels,
  registrationStatusFilters,
} from "./registration-lifecycle";
export type { RegistrationDetailStatus } from "./registration-lifecycle";
