import "server-only";
import { companyMemberInvitationRuntime } from "@repo/company-registration/member-invitation-runtime";
import { Effect } from "effect";

import type { CompanyMemberInvitationId } from "../domain/identity";
import { acceptCompanyMemberInvitation } from "../programs/company-member-onboarding";
import type { AcceptCompanyMemberInvitationInput } from "../programs/company-member-onboarding";
import { dispatchCompanyMemberInvitationEvent } from "../programs/invitation-lifecycle-events";
import type { DispatchInvitationLifecycleEventInput } from "../programs/invitation-lifecycle-events";

export const acceptCompanyMemberInvitationForClerk = async (input: {
  readonly acceptedAt: Date;
  readonly acceptedIdentity: AcceptCompanyMemberInvitationInput["acceptedIdentity"];
  readonly companyMemberInvitationId: CompanyMemberInvitationId;
}): Promise<void> => {
  await companyMemberInvitationRuntime.runPromise(
    acceptCompanyMemberInvitation({
      acceptedAt: input.acceptedAt,
      acceptedIdentity: input.acceptedIdentity,
      reference: {
        companyMemberInvitationId: input.companyMemberInvitationId,
        referenceType: "company_member_invitation",
      },
    })
  );
};
export const dispatchWorkosCompanyMemberInvitationEvent = async (
  input: DispatchInvitationLifecycleEventInput
): Promise<void> => {
  await companyMemberInvitationRuntime.runPromise(
    dispatchCompanyMemberInvitationEvent(input).pipe(Effect.asVoid)
  );
};
