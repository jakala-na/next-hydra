import { identityRoleAssignmentsLayer } from "@repo/auth/identity-roles";
import { companyMemberIdentityProjectionLayer } from "@repo/auth/invitations";
import { commerceAccountsLayer } from "@repo/commerce-provider/commerce-accounts";
import {
  companyInvitationsLayer,
  withCompanyMemberIdentityProjection,
} from "@repo/commerce-provider/registration";
import {
  acceptCompanyMemberInvitation,
  dispatchInvitationLifecycleEvent,
} from "@repo/company-registration";
import type {
  AuthUserId,
  CompanyMemberInvitationId,
  Email,
  InvitationId,
  InvitationLifecycleEventType,
  PersonName,
} from "@repo/company-registration";
import { Layer, ManagedRuntime } from "effect";

import { registrationInvitationLayer } from "@/lib/registration/workflow-runtime";

export interface AcceptedCompanyMemberIdentityInput {
  readonly authUserId: AuthUserId;
  readonly email: Email;
  readonly firstName?: PersonName;
  readonly lastName?: PersonName;
}

const companyMemberInvitationRuntime = ManagedRuntime.make(
  Layer.mergeAll(
    companyInvitationsLayer,
    commerceAccountsLayer,
    withCompanyMemberIdentityProjection(
      companyMemberIdentityProjectionLayer,
      identityRoleAssignmentsLayer
    ),
    registrationInvitationLayer
  )
);

export const acceptCompanyMemberInvitationForClerk = async (input: {
  readonly acceptedAt: Date;
  readonly acceptedIdentity: AcceptedCompanyMemberIdentityInput;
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

export const dispatchWorkosInvitationEvent = async (input: {
  readonly event: InvitationLifecycleEventType;
  readonly invitationId: InvitationId;
}): Promise<void> => {
  await companyMemberInvitationRuntime.runPromise(
    dispatchInvitationLifecycleEvent(input)
  );
};
