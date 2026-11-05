import type { CompanyPurchasingPolicyKey } from "@repo/commerce-core/domain/company-purchasing-policy";
import type { CommerceAccountUnavailable } from "@repo/commerce-core/services/commerce-accounts";
import type { CompanyPurchasingPolicies } from "@repo/commerce-core/services/company-purchasing-policies";
import { DateTime, Effect, Redacted } from "effect";

import { RegistrationReviewerActor } from "../domain/actors";
import { ApprovedDecision, RejectedDecision } from "../domain/approval";
import type { RegistrationId } from "../domain/identity";
import type { Registration } from "../domain/registration";
import { RegistrationWorkflow } from "../services/registration-workflow";
import type {
  RegistrationReviewWorkflowDecision,
  RegistrationReviewWorkflowReviewer,
  RegistrationWorkflowResumeOutcomeUnknown,
} from "../services/registration-workflow";
import { Registrations } from "../services/registrations";
import type { RegistrationDecisionTransitionError } from "../services/registrations";
import { validateRegistrationPurchasingPolicy } from "./registration-purchasing";

export {
  RegistrationReviewWorkflowDecision,
  RegistrationReviewWorkflowReviewer,
} from "../services/registration-workflow";

export const registrationReviewerActorFromWorkflow = (
  reviewer: RegistrationReviewWorkflowReviewer
) =>
  new RegistrationReviewerActor({
    actorType: "registration_reviewer",
    authUserId: reviewer.authUserId,
    email:
      reviewer.email === undefined
        ? undefined
        : Redacted.make(reviewer.email, { label: "email" }),
    name: reviewer.name,
  });

export interface AcceptRegistrationReviewDecisionInput {
  readonly purchasingPolicyKey?: CompanyPurchasingPolicyKey;
  readonly registrationId: RegistrationId;
  readonly decision: "approved" | "rejected";
  readonly reviewer: RegistrationReviewerActor;
  readonly reason?: string;
}

const toWorkflowReviewer = (
  reviewer: RegistrationReviewerActor
): RegistrationReviewWorkflowReviewer => ({
  authUserId: reviewer.authUserId,
  email:
    reviewer.email === undefined ? undefined : Redacted.value(reviewer.email),
  name: reviewer.name,
});

export const acceptRegistrationReviewDecision = Effect.fn(
  "acceptRegistrationReviewDecision"
)(function* acceptRegistrationReviewDecision(
  input: AcceptRegistrationReviewDecisionInput
): Effect.fn.Return<
  Registration,
  | RegistrationDecisionTransitionError
  | CommerceAccountUnavailable
  | RegistrationWorkflowResumeOutcomeUnknown,
  Registrations | RegistrationWorkflow | CompanyPurchasingPolicies
> {
  const registrations = yield* Registrations;
  const workflow = yield* RegistrationWorkflow;
  const current = yield* registrations.get(input.registrationId);
  const purchasingPolicy = yield* validateRegistrationPurchasingPolicy(
    current,
    input.decision,
    input.purchasingPolicyKey
  );
  const evidence = {
    actor: input.reviewer,
    decidedAt: yield* DateTime.nowAsDate,
    reason: input.reason,
  };
  const registration = yield* registrations.markApprovalProcessing({
    decision:
      input.decision === "approved"
        ? new ApprovedDecision({
            ...evidence,
            decision: "approved",
            purchasingPolicy,
          })
        : new RejectedDecision({ ...evidence, decision: "rejected" }),
    registrationId: input.registrationId,
  });
  if (registration._tag !== "ApprovalProcessingRegistration") {
    return registration;
  }

  // Retries deliver the decision that won the write, including its reviewer.
  const { decision } = registration;
  const payload: RegistrationReviewWorkflowDecision = {
    decision: decision.decision,
    reviewer: toWorkflowReviewer(decision.actor),
  };
  if (
    decision.decision === "approved" &&
    decision.purchasingPolicyKey !== undefined
  ) {
    Object.assign(payload, {
      purchasingPolicyKey: decision.purchasingPolicyKey,
    });
  }
  if (decision.reason !== undefined) {
    Object.assign(payload, { reason: decision.reason });
  }
  yield* workflow.resumeReview(input.registrationId, payload);

  return registration;
});
