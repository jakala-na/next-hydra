import { CompanyPurchasingPolicy } from "@repo/commerce-core/domain/company-purchasing-policy";
import { Schema } from "effect";

import { RegistrationReviewerActor } from "./actors";

export class ApprovedDecision extends Schema.Class<ApprovedDecision>(
  "ApprovedDecision"
)({
  actor: RegistrationReviewerActor,
  decidedAt: Schema.Date,
  decision: Schema.Literal("approved"),
  purchasingPolicy: Schema.optional(CompanyPurchasingPolicy),
  reason: Schema.optional(Schema.String),
}) {
  get purchasingPolicyKey() {
    return this.purchasingPolicy?.key;
  }
}

export class RejectedDecision extends Schema.Class<RejectedDecision>(
  "RejectedDecision"
)({
  actor: RegistrationReviewerActor,
  decidedAt: Schema.Date,
  decision: Schema.Literal("rejected"),
  reason: Schema.optional(Schema.String),
}) {}
