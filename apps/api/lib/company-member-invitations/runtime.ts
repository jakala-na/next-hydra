import { companyMemberIdentityProjectionLayer } from "@repo/auth/invitations";
import { commerceAccountsLayer } from "@repo/commerce-provider/commerce-accounts";
import {
  DEFAULT_COMPANY_MEMBER_INVITATION_CONTAINER,
  versionedKeyValueStoreLayer,
} from "@repo/commerce-provider/versioned-store";
import {
  acceptCompanyMemberInvitation,
  dispatchInvitationLifecycleEvent,
  CompanyMemberInvitationRecords,
} from "@repo/company-registration";
import type {
  AuthUserId,
  CompanyMemberInvitationId,
  Email,
  InvitationId,
  InvitationLifecycleEventType,
  PersonName,
} from "@repo/company-registration";
import { Config, Effect, Layer, ManagedRuntime } from "effect";

import { registrationInvitationLayer } from "@/lib/registration/workflow-runtime";

export interface AcceptedCompanyMemberIdentityInput {
  readonly authUserId: AuthUserId;
  readonly email: Email;
  readonly firstName?: PersonName;
  readonly lastName?: PersonName;
}

const recordsLayer = Layer.unwrap(
  Config.String("COMPANY_MEMBER_INVITATION_CONTAINER").pipe(
    Config.orElse(() =>
      Config.succeed(DEFAULT_COMPANY_MEMBER_INVITATION_CONTAINER)
    ),
    Effect.map((container) =>
      CompanyMemberInvitationRecords.layerStorage.pipe(
        Layer.provide(versionedKeyValueStoreLayer({ container }))
      )
    )
  )
);

const companyMemberInvitationRuntime = ManagedRuntime.make(
  Layer.mergeAll(
    recordsLayer,
    commerceAccountsLayer,
    companyMemberIdentityProjectionLayer,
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
