import type { CompanyPurchasingPolicyKey } from "@repo/commerce-core/domain/company-purchasing-policy";
import { sameCompanyPurchasingPolicy } from "@repo/commerce-core/domain/company-purchasing-policy";
import { CompanyPurchasingPolicies } from "@repo/commerce-core/services/company-purchasing-policies";
import { Effect } from "effect";

import type { Registration } from "../domain/registration";
import { RegistrationTransitionConflict } from "../services/registrations";

export const validateRegistrationPurchasingPolicy = Effect.fn(
  "Registration.validatePurchasingPolicy"
)(function* (
  registration: Registration,
  decision: "approved" | "rejected",
  policyKey: CompanyPurchasingPolicyKey | undefined
) {
  const conflict = () =>
    new RegistrationTransitionConflict({
      attemptedDecision: decision,
      currentState: registration._tag,
      message:
        "Select a configured purchasing policy for this Store. An existing decision's policy cannot be changed.",
      registrationId: registration.id,
    });
  if (decision === "rejected") {
    if (policyKey !== undefined) {
      return yield* conflict();
    }
    return undefined;
  }
  if (registration._tag === "ApprovedRegistration") {
    if (
      policyKey !== undefined &&
      registration.decision.purchasingPolicyKey !== policyKey
    ) {
      return yield* conflict();
    }
    return registration.decision.purchasingPolicy;
  }
  if (
    registration._tag === "ApprovalProcessingRegistration" &&
    registration.requestedPurchasingPolicy?.key !== policyKey
  ) {
    return yield* conflict();
  }
  const policies = yield* CompanyPurchasingPolicies;
  const choices = yield* policies.list(registration.storeKey);
  if (
    (choices.length > 0 || policyKey !== undefined) &&
    !choices.some(({ key }) => key === policyKey)
  ) {
    return yield* conflict();
  }
  const selected = choices.find(({ key }) => key === policyKey);
  if (
    registration._tag === "ApprovalProcessingRegistration" &&
    !sameCompanyPurchasingPolicy(
      selected,
      registration.requestedPurchasingPolicy
    )
  ) {
    return yield* conflict();
  }
  return selected;
});
