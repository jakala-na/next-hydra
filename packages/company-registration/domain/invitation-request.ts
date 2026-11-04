import { Schema } from "effect";

import { Actor } from "./actors";
import { InvitationId } from "./identity";
import { RegistrationApprovalIntent } from "./invitations";

/** A registration's invitation, including its exact external delivery when issued. */
export class RegistrationInvitationRequest extends Schema.Class<RegistrationInvitationRequest>(
  "RegistrationInvitationRequest"
)({
  intent: RegistrationApprovalIntent,
  issuedBy: Actor,
  createdAt: Schema.Date,
  providerInvitationId: Schema.optional(InvitationId),
}) {}
