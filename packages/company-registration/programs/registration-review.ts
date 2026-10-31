import type { CompanyPurchasingPolicyKey } from "@repo/commerce-core/domain/company-purchasing-policy";
import type { CommerceAccountUnavailable } from "@repo/commerce-core/services/commerce-accounts";
import type { CompanyPurchasingPolicies } from "@repo/commerce-core/services/company-purchasing-policies";
import { Effect, Redacted } from "effect";

import { RegistrationReviewerActor } from "../domain/actors";
import type { RegistrationId } from "../domain/identity";
import type { Registration } from "../domain/registration";
import { RegistrationWorkflow } from "../services/registration-workflow";
import type {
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
    email: Redacted.make(reviewer.email, { label: "email" }),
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
  email: Redacted.value(reviewer.email),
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
  const { registration, transitioned } =
    yield* registrations.markApprovalProcessing({
      decision: input.decision,
      purchasingPolicy,
      registrationId: input.registrationId,
    });

  if (!transitioned) {
    return registration;
  }

  yield* workflow.resumeReview(input.registrationId, {
    decision: input.decision,
    ...(input.purchasingPolicyKey === undefined
      ? {}
      : { purchasingPolicyKey: input.purchasingPolicyKey }),
    reviewer: toWorkflowReviewer(input.reviewer),
    ...(input.reason === undefined ? {} : { reason: input.reason }),
  });

  return registration;
});
