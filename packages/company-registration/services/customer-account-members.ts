import {
  CustomerAccountCompanyMemberInvitationId,
  CustomerAccountIdentityLookupFailure,
  CustomerAccountInvitationId,
  CustomerAccountInvitationListItem,
  CustomerAccountMemberInvitation,
  CustomerAccountMemberProvisioned,
  CustomerAccountMembers,
  InvitationPolicyError as CustomerAccountInvitationPolicyError,
} from "@repo/commerce-b2b/services/customer-account-members";
import type { CustomerAccountCompanyActor } from "@repo/commerce-b2b/services/customer-account-members";
/* oxlint-disable typescript/no-unsafe-assignment -- Effect Schema branded invitation fields are checked by tsc but appear opaque to the lint analyzer across the bounded-context adapter. */
import { CompanyMemberProvisioning } from "@repo/commerce-core/services/company-member-provisioning";
import { Effect, Layer, Redacted, Schema } from "effect";

import { CompanyActor } from "../domain/actors";
import {
  AuthUserId,
  CompanyMemberInvitationId,
  Email,
  PersonName,
} from "../domain/identity";
import type { CompanyMemberInvitation } from "../domain/invitations";
import { CompanyRoles } from "../domain/roles";
import {
  addCompanyMember,
  listCurrentCompanyMemberInvitations,
  reissueCompanyMemberInvite,
  revokeCompanyMemberInvite,
} from "../programs/company-member-invitations";
import { CompanyInvitationPolicy } from "./company-invitation-policy";
import { CompanyMemberIdentityProjection } from "./company-member-identity-projection";
import { CompanyMemberInvitationRecords } from "./company-member-invitation-records";
import {
  IdentityUsers,
  isRecoverableIdentityUserLookupFailure,
} from "./identity-users";
import { CompanyMemberInvitations, InvitationDeliveries } from "./invitations";

const toRegistrationCompanyRoles = Schema.decodeUnknownSync(CompanyRoles);

const toCompanyActor = (actor: CustomerAccountCompanyActor) =>
  new CompanyActor({
    actorType: "company",
    authUserId: AuthUserId.make(String(actor.authUserId)),
    businessUnitId: actor.businessUnitId,
    email: Redacted.make(Email.make(Redacted.value(actor.email)), {
      label: "email",
    }),
    roles: toRegistrationCompanyRoles(actor.roles),
  });

const policyFailure = (error: { readonly message: string }) =>
  new CustomerAccountInvitationPolicyError({ message: error.message });

const invitationReceipt = (
  invitation: {
    readonly expiresAt: Date;
    readonly id: string;
  },
  inviteeEmail: Redacted.Redacted
) =>
  new CustomerAccountMemberInvitation({
    expiresAt: invitation.expiresAt,
    invitationId: CustomerAccountInvitationId.make(invitation.id),
    inviteeEmail,
  });

const invitationStatus = (invitation: CompanyMemberInvitation) => {
  switch (invitation._tag) {
    case "PendingInvitation": {
      return "pending" as const;
    }
    case "AcceptedInvitation": {
      return "accepted" as const;
    }
    case "ExpiredInvitation": {
      return "expired" as const;
    }
    case "RevokedInvitation": {
      return "revoked" as const;
    }
    default: {
      return invitation satisfies never;
    }
  }
};
const invitationListItem = (invitation: CompanyMemberInvitation) => {
  const item = {
    companyMemberInvitationId: CustomerAccountCompanyMemberInvitationId.make(
      invitation.intent.companyMemberInvitationId
    ),
    expiresAt: invitation.expiresAt,
    firstName: invitation.intent.inviteeName.firstName,
    inviteeEmail: invitation.intent.inviteeEmail,
    lastName: invitation.intent.inviteeName.lastName,
    roles: invitation.intent.roles,
    status: invitationStatus(invitation),
  };

  return new CustomerAccountInvitationListItem(
    invitation._tag === "AcceptedInvitation"
      ? {
          ...item,
          acceptedAuthUserId: AuthUserId.make(invitation.acceptedBy.authUserId),
        }
      : item
  );
};

export const customerAccountMembersLayer = Layer.effect(
  CustomerAccountMembers,
  Effect.gen(function* () {
    const commerceAccounts = yield* CompanyMemberProvisioning;
    const deliveries = yield* InvitationDeliveries;
    const invitations = yield* CompanyMemberInvitations;
    const identityUsers = yield* IdentityUsers;
    const identityProjection = yield* CompanyMemberIdentityProjection;
    const policy = yield* CompanyInvitationPolicy;
    const records = yield* CompanyMemberInvitationRecords;

    const provideInvitationServices = <A, E, R>(
      effect: Effect.Effect<A, E, R>
    ) =>
      effect.pipe(
        Effect.provideService(CompanyMemberInvitations, invitations),
        Effect.provideService(InvitationDeliveries, deliveries),
        Effect.provideService(CompanyMemberInvitationRecords, records),
        Effect.provideService(CompanyInvitationPolicy, policy),
        Effect.provideService(CompanyMemberProvisioning, commerceAccounts),
        Effect.provideService(IdentityUsers, identityUsers),
        Effect.provideService(
          CompanyMemberIdentityProjection,
          identityProjection
        )
      );

    return CustomerAccountMembers.of({
      cancelInvitation: Effect.fn("CustomerAccountMembers.cancelInvitation")(
        function* (input) {
          yield* provideInvitationServices(
            revokeCompanyMemberInvite({
              actor: toCompanyActor(input.actor),
              companyMemberInvitationId: CompanyMemberInvitationId.make(
                String(input.companyMemberInvitationId)
              ),
            })
          ).pipe(
            Effect.catchTag("InvitationPolicyError", (error) =>
              Effect.fail(policyFailure(error))
            )
          );
        }
      ),
      invite: Effect.fn("CustomerAccountMembers.invite")(function* (input) {
        const invitation = yield* provideInvitationServices(
          addCompanyMember({
            actor: toCompanyActor(input.actor),
            inviteeEmail: Redacted.make(
              Email.make(Redacted.value(input.inviteeEmail)),
              { label: "email" }
            ),
            inviteeName: {
              firstName: Redacted.make(
                PersonName.make(Redacted.value(input.inviteeName.firstName)),
                { label: "personName" }
              ),
              lastName: Redacted.make(
                PersonName.make(Redacted.value(input.inviteeName.lastName)),
                { label: "personName" }
              ),
            },
            roles: toRegistrationCompanyRoles(input.roles),
          })
        ).pipe(
          Effect.catchTag("IdentityUserLookupFailure", (error) =>
            isRecoverableIdentityUserLookupFailure(error)
              ? Effect.fail(
                  new CustomerAccountIdentityLookupFailure({
                    cause: error.cause,
                    message: error.message,
                    reason: "unavailable",
                  })
                )
              : Effect.die(error)
          ),
          Effect.catchTag("InvitationPolicyError", (error) =>
            Effect.fail(policyFailure(error))
          )
        );

        return invitation._tag === "CompanyMemberProvisioned"
          ? new CustomerAccountMemberProvisioned({
              customerId: invitation.membership.customerId,
              inviteeEmail: invitation.inviteeEmail,
            })
          : invitationReceipt(invitation, input.inviteeEmail);
      }),
      isMemberProvisioning: Effect.fn(
        "CustomerAccountMembers.isMemberProvisioning"
      )((input) =>
        records
          .listByBusinessUnit(input.businessUnitId)
          .pipe(
            Effect.map((stored) =>
              stored.some(
                (invitation) =>
                  invitation._tag === "AcceptedInvitation" &&
                  invitation.provisionedMembership === undefined &&
                  invitation.acceptedBy.authUserId === input.authUserId
              )
            )
          )
      ),
      listInvitations: Effect.fn("CustomerAccountMembers.listInvitations")(
        function* (actor) {
          const companyActor = toCompanyActor(actor);
          const storedInvitations = yield* provideInvitationServices(
            listCurrentCompanyMemberInvitations({ actor: companyActor })
          ).pipe(
            Effect.catchTag("InvitationPolicyError", (error) =>
              Effect.fail(policyFailure(error))
            )
          );

          return storedInvitations.map(invitationListItem);
        }
      ),
      projectMemberIdentity: Effect.fn(
        "CustomerAccountMembers.projectMemberIdentity"
      )((input) =>
        identityProjection.projectMembership({
          authUserId: AuthUserId.make(input.authUserId),
          businessUnitId: input.businessUnitId,
          roles: input.roles,
        })
      ),
      reissueInvitation: Effect.fn("CustomerAccountMembers.reissueInvitation")(
        function* (input) {
          const invitation = yield* provideInvitationServices(
            reissueCompanyMemberInvite({
              actor: toCompanyActor(input.actor),
              companyMemberInvitationId: CompanyMemberInvitationId.make(
                input.companyMemberInvitationId
              ),
            })
          ).pipe(
            Effect.catchTag("InvitationPolicyError", (error) =>
              Effect.fail(policyFailure(error))
            )
          );

          return invitationReceipt(invitation, invitation.intent.inviteeEmail);
        }
      ),
      removeMemberIdentity: Effect.fn(
        "CustomerAccountMembers.removeMemberIdentity"
      )((input) =>
        identityProjection.removeMembership({
          authUserId: AuthUserId.make(input.authUserId),
          businessUnitId: input.businessUnitId,
        })
      ),
    });
  })
);
