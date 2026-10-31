import type { IdentityMembershipProjectionFailure } from "@repo/auth-contract/identity-memberships";
import type {
  CommerceCompanyMember,
  CommerceCustomerId,
  CompanyRoles,
} from "@repo/commerce-core/domain/commerce-account";
import { AuthUserId as CustomerAccountAuthUserId } from "@repo/commerce-core/domain/commerce-request-context";
import type { CommerceAccountUnavailable } from "@repo/commerce-core/services/commerce-accounts";
import { CommerceBuyerAccounts } from "@repo/commerce-core/services/commerce-buyer-accounts";
import { CommerceCompanyMemberships } from "@repo/commerce-core/services/commerce-company-memberships";
import type { CommerceCompanyMemberRemoval } from "@repo/commerce-core/services/commerce-company-memberships";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { Effect, Option, Redacted } from "effect";

import { hasCompanyPermission } from "../permissions";
import { CompanyMemberRemovalRecords } from "../services/company-member-removal-records";
import type {
  CompanyMemberRemovalPersistenceFailure,
  CompanyMemberRemovalRecord,
} from "../services/company-member-removal-records";
import {
  CompanyMemberManagementForbidden,
  CompanyMemberRemovalConflict,
  CustomerAccountCompanyActor,
  CustomerAccountMemberListItem,
  CustomerAccountMembers,
  CustomerAccountPeople,
  CustomerAccountProfileIncomplete,
} from "../services/customer-account-members";
import type {
  CustomerAccountCompanyMemberInvitationId,
  InviteCustomerAccountMemberFailure,
  ManageCustomerAccountInvitationFailure,
} from "../services/customer-account-members";

export interface IssueCompanyMemberInvitationInput {
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly roles: CompanyRoles;
}

type CustomerAccountInvitationFailure =
  | InviteCustomerAccountMemberFailure
  | ManageCustomerAccountInvitationFailure;

const logInvitationDiagnostic = (error: CustomerAccountInvitationFailure) => {
  if (
    error._tag === "PermissionCheckFailure" ||
    error._tag === "CompanyMemberInvitationPersistenceFailure" ||
    error._tag === "InvitationIssueOutcomeUnknown" ||
    error._tag === "InvitationProviderFailure"
  ) {
    return Effect.logError(error.message, error.cause);
  }

  return Effect.void;
};

const getCustomerAccountActor = Effect.fn("CustomerAccount.getCompanyActor")(
  function* () {
    const context = yield* CommerceContext;
    const principal = yield* CommerceContext.companyPrincipal();
    const profile = yield* context.customerProfile();

    if (profile.email === undefined) {
      return yield* new CustomerAccountProfileIncomplete({
        message:
          "The company administrator profile does not have an email address",
      });
    }

    return new CustomerAccountCompanyActor({
      authUserId: principal.authUserId,
      businessUnitId: principal.businessUnitId,
      email: profile.email,
      roles: principal.roles,
    });
  }
);

export const issueCompanyMemberInvitation = Effect.fn(
  "CustomerAccount.issueCompanyMemberInvitation"
)(function* (input: IssueCompanyMemberInvitationInput) {
  const actor = yield* getCustomerAccountActor();
  const members = yield* CustomerAccountMembers;
  return yield* members
    .invite({
      actor,
      inviteeEmail: Redacted.make(input.email, { label: "email" }),
      inviteeName: {
        firstName: Redacted.make(input.firstName, { label: "personName" }),
        lastName: Redacted.make(input.lastName, { label: "personName" }),
      },
      roles: input.roles,
    })
    .pipe(Effect.tapError(logInvitationDiagnostic));
});

export const cancelCompanyMemberInvitation = Effect.fn(
  "CustomerAccount.cancelCompanyMemberInvitation"
)(function* (
  companyMemberInvitationId: CustomerAccountCompanyMemberInvitationId
) {
  const actor = yield* getCustomerAccountActor();
  const members = yield* CustomerAccountMembers;

  yield* members
    .cancelInvitation({
      actor,
      companyMemberInvitationId,
    })
    .pipe(Effect.tapError(logInvitationDiagnostic));
});

export const reissueCompanyMemberInvitation = Effect.fn(
  "CustomerAccount.reissueCompanyMemberInvitation"
)(function* (
  companyMemberInvitationId: CustomerAccountCompanyMemberInvitationId
) {
  const actor = yield* getCustomerAccountActor();
  const members = yield* CustomerAccountMembers;

  return yield* members
    .reissueInvitation({
      actor,
      companyMemberInvitationId,
    })
    .pipe(Effect.tapError(logInvitationDiagnostic));
});

export const removeCompanyMember = Effect.fn(
  "CustomerAccount.removeCompanyMember"
)(function* (customerId: CommerceCustomerId) {
  const actor = yield* getCustomerAccountActor();
  if (!(yield* hasCompanyPermission("company.members.remove"))) {
    return yield* new CompanyMemberManagementForbidden({
      message: "You do not have permission to remove company members.",
    });
  }

  const memberships = yield* CommerceCompanyMemberships;
  const removalRecords = yield* CompanyMemberRemovalRecords;
  const customerAccountMembers = yield* CustomerAccountMembers;
  const targetCustomerId = customerId;
  const principal = yield* CommerceContext.companyPrincipal();

  const finishRemoval = (
    record: CompanyMemberRemovalRecord,
    removal: CommerceCompanyMemberRemoval
  ): Effect.Effect<
    void,
    CompanyMemberRemovalPersistenceFailure | IdentityMembershipProjectionFailure
  > =>
    Effect.gen(function* () {
      if (record.authUserId === undefined) {
        yield* removalRecords.complete(record);
        return;
      }
      yield* customerAccountMembers.removeMemberIdentity({
        authUserId: record.authUserId,
        businessUnitId: record.businessUnitId,
      });
      if (removal.customerDisposition === "retained") {
        yield* customerAccountMembers.projectMemberIdentity({
          authUserId: record.authUserId,
          businessUnitId: removal.remainingMembership.businessUnitId,
          roles: removal.remainingMembership.roles,
        });
      }

      yield* removalRecords.complete(record);
    });

  const resumeAuthorizedRemoval = (
    missingReceiptMessage: string
  ): Effect.Effect<
    void,
    | CommerceAccountUnavailable
    | CompanyMemberRemovalConflict
    | CompanyMemberRemovalPersistenceFailure
    | IdentityMembershipProjectionFailure
  > =>
    Effect.gen(function* () {
      const receipt = yield* removalRecords.find({
        businessUnitId: actor.businessUnitId,
        customerId: targetCustomerId,
      });
      if (Option.isNone(receipt)) {
        return yield* new CompanyMemberRemovalConflict({
          message: missingReceiptMessage,
        });
      }
      if (receipt.value.status === "completed") {
        return;
      }

      const removal =
        yield* memberships.reconcileCustomerDisposition(targetCustomerId);
      yield* finishRemoval(receipt.value, removal);
    });

  const removeFromCurrentRoster = (
    remainingAttempts: number
  ): Effect.Effect<
    void,
    | CompanyMemberManagementForbidden
    | CompanyMemberRemovalConflict
    | CompanyMemberRemovalPersistenceFailure
    | CommerceAccountUnavailable
    | IdentityMembershipProjectionFailure
    | ManageCustomerAccountInvitationFailure
  > =>
    Effect.gen(function* () {
      const roster = yield* memberships.getRoster(actor.businessUnitId);
      const target = roster.members.find(
        (member) => member.customerId === targetCustomerId
      );

      if (target === undefined) {
        return yield* resumeAuthorizedRemoval(
          "This member no longer belongs to the current company"
        );
      }
      if (
        !roster.members.some(
          (member) => member.customerId === principal.customerId
        )
      ) {
        return yield* new CompanyMemberManagementForbidden({
          message: "You no longer belong to this company.",
        });
      }
      if (!target.directlyAssociated) {
        return yield* resumeAuthorizedRemoval(
          "This company member is inherited and must be managed by the owning company"
        );
      }
      if (
        target.customerId === principal.customerId ||
        target.authUserId === actor.authUserId
      ) {
        return yield* new CompanyMemberRemovalConflict({
          message: "Company administrators cannot remove themselves",
        });
      }
      if (
        target.authUserId !== undefined &&
        (yield* customerAccountMembers
          .isMemberProvisioning({
            authUserId: CustomerAccountAuthUserId.make(target.authUserId),
            businessUnitId: actor.businessUnitId,
          })
          .pipe(Effect.tapError(logInvitationDiagnostic)))
      ) {
        return yield* new CompanyMemberRemovalConflict({
          message:
            "This company membership is still completing invitation provisioning",
        });
      }

      if (target.canRemove === false) {
        return yield* new CompanyMemberRemovalConflict({
          message:
            "This company membership must be managed in the provider administration",
        });
      }
      // The authorized acting manager remains: self-removal is rejected above.

      const removal = yield* removalRecords.begin({
        authUserId:
          target.authUserId === undefined
            ? undefined
            : CustomerAccountAuthUserId.make(target.authUserId),
        businessUnitId: actor.businessUnitId,
        customerId: targetCustomerId,
      });

      const result = yield* memberships
        .removeMember({
          businessUnitId: actor.businessUnitId,
          customerId: targetCustomerId,
          expectedRevision: roster.revision,
        })
        .pipe(
          Effect.map(Option.some),
          Effect.catchTag("CommerceCompanyMembershipChanged", () =>
            remainingAttempts > 0
              ? removeFromCurrentRoster(remainingAttempts - 1).pipe(
                  Effect.as(Option.none())
                )
              : Effect.fail(
                  new CompanyMemberRemovalConflict({
                    message:
                      "Company membership changed repeatedly; refresh before removing this member",
                  })
                )
          )
        );

      if (Option.isNone(result)) {
        return;
      }
      yield* finishRemoval(removal, result.value);
    });

  return yield* removeFromCurrentRoster(2);
});

const memberNames = (
  member: CommerceCompanyMember
): Pick<CustomerAccountMemberListItem, "firstName" | "lastName"> => {
  if (member.firstName !== undefined && member.lastName !== undefined) {
    return { firstName: member.firstName, lastName: member.lastName };
  }
  if (member.firstName !== undefined) {
    return { firstName: member.firstName };
  }
  if (member.lastName !== undefined) {
    return { lastName: member.lastName };
  }
  return {};
};

export const getCustomerAccountOverview = Effect.fn(
  "CustomerAccount.getOverview"
)(function* () {
  const context = yield* CommerceContext;
  const principal = yield* CommerceContext.companyPrincipal();
  const accounts = yield* CommerceBuyerAccounts;
  const memberships =
    yield* accounts.listBusinessUnitMembershipsForCustomerInStore(
      principal.customerId,
      context.store
    );
  const membership = memberships.find(
    ({ businessUnitId }) => businessUnitId === principal.businessUnitId
  );

  if (membership === undefined) {
    return null;
  }

  const [canInvite, canRemoveMembers, canManageInvitations] = yield* Effect.all(
    [
      hasCompanyPermission("company.members.invite"),
      hasCompanyPermission("company.members.remove"),
      hasCompanyPermission("company.invitations.manage"),
    ]
  );
  const canManageMembers =
    canInvite || canRemoveMembers || canManageInvitations;
  const people = canManageMembers
    ? yield* Effect.gen(function* () {
        const actor = yield* getCustomerAccountActor();
        const invitationService = yield* CustomerAccountMembers;
        const membershipCapability = yield* CommerceCompanyMemberships;
        const [invitations, roster] = yield* Effect.all(
          [
            canManageInvitations
              ? invitationService.listInvitations(actor)
              : Effect.succeed([]),
            membershipCapability.getRoster(actor.businessUnitId),
          ],
          { concurrency: 2 }
        );
        const provisioningAuthUserIds = new Set(
          invitations.flatMap((invitation) =>
            invitation.status === "accepted" &&
            invitation.acceptedAuthUserId !== undefined
              ? [invitation.acceptedAuthUserId]
              : []
          )
        );

        return new CustomerAccountPeople({
          invitations,
          members: roster.members
            .filter(
              (member) =>
                member.authUserId === undefined ||
                !provisioningAuthUserIds.has(
                  CustomerAccountAuthUserId.make(member.authUserId)
                )
            )
            .map(
              (member) =>
                new CustomerAccountMemberListItem({
                  authUserId:
                    member.authUserId === undefined
                      ? undefined
                      : CustomerAccountAuthUserId.make(member.authUserId),
                  canRemove:
                    canRemoveMembers &&
                    (member.canRemove ?? member.directlyAssociated),
                  customerId: member.customerId,
                  email: member.email,
                  ...memberNames(member),
                  roles: member.roles,
                })
            ),
        });
      })
    : new CustomerAccountPeople({ invitations: [], members: [] });

  return {
    canInvite,
    canManageMembers,
    companyLabel: membership.businessUnitLabel,
    currentAuthUserId: principal.authUserId,
    people,
  };
});
