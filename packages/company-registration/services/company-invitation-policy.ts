import {
  PermissionAdapter,
  Permissions,
} from "@repo/auth-contract/permissions";
import type { PermissionCheckFailure } from "@repo/auth-contract/permissions";
import {
  companyAuthorization,
  companyPermissionContext,
} from "@repo/commerce-b2b/permissions";
import type { CompanyPermission } from "@repo/commerce-b2b/permissions";
/* oxlint-disable max-classes-per-file, unicorn/throw-new-error -- The policy service and its Registration-owned typed failure form one cohesive domain capability; Effect Schema tagged-error construction is not recognized by the lint analyzer. */
import { Context, Effect, Layer, Redacted, Schema } from "effect";

import type { CompanyActor } from "../domain/actors";
import type { CommerceBusinessUnitId, RedactedEmail } from "../domain/identity";
import type { CompanyMemberIntent } from "../domain/invitations";
import type { CompanyRoles } from "../domain/roles";
import { InvitationConflict } from "./invitations";

export class InvitationPolicyError extends Schema.TaggedError<InvitationPolicyError>()(
  "InvitationPolicyError",
  { message: Schema.String }
) {}

export interface AuthorizeIssueInviteInput {
  readonly actor: CompanyActor;
  readonly inviteeEmail: RedactedEmail;
  readonly roles: CompanyRoles;
}

export interface AuthorizeRevokeInviteInput {
  readonly actor: CompanyActor;
  readonly intent: CompanyMemberIntent;
}

export interface AuthorizeManageCompanyInput {
  readonly actor: CompanyActor;
  readonly businessUnitId: CommerceBusinessUnitId;
}

export class CompanyInvitationPolicy extends Context.Service<
  CompanyInvitationPolicy,
  {
    readonly authorizeIssueInvite: (
      input: AuthorizeIssueInviteInput
    ) => Effect.Effect<
      void,
      InvitationConflict | InvitationPolicyError | PermissionCheckFailure
    >;
    readonly authorizeRevokeInvite: (
      input: AuthorizeRevokeInviteInput
    ) => Effect.Effect<void, InvitationPolicyError | PermissionCheckFailure>;
    readonly authorizeManageCompany: (
      input: AuthorizeManageCompanyInput
    ) => Effect.Effect<void, InvitationPolicyError | PermissionCheckFailure>;
  }
>()("@repo/company-registration/CompanyInvitationPolicy") {
  static readonly layer = Layer.effect(
    CompanyInvitationPolicy,
    Effect.gen(function* () {
      const adapter = yield* PermissionAdapter;
      const requirePermission = (
        actor: CompanyActor,
        permission: CompanyPermission,
        message: string
      ) =>
        companyAuthorization.has(permission).pipe(
          Effect.provide(
            Permissions.layerWith(companyPermissionContext(actor), adapter)
          ),
          Effect.flatMap((allowed) =>
            allowed
              ? Effect.void
              : Effect.fail(new InvitationPolicyError({ message }))
          )
        );
      return CompanyInvitationPolicy.of({
        authorizeIssueInvite: (input) => {
          const issuerEmail = Redacted.value(input.actor.email)
            .trim()
            .toLowerCase();
          const inviteeEmail = Redacted.value(input.inviteeEmail)
            .trim()
            .toLowerCase();

          return requirePermission(
            input.actor,
            "company.members.invite",
            "You do not have permission to invite company members."
          ).pipe(
            Effect.andThen(
              issuerEmail === inviteeEmail
                ? Effect.fail(
                    new InvitationConflict({
                      message:
                        "A company administrator cannot invite their own email address",
                    })
                  )
                : Effect.void
            )
          );
        },
        authorizeManageCompany: (input) =>
          requirePermission(
            input.actor,
            "company.invitations.manage",
            "You do not have permission to manage company invitations."
          ).pipe(
            Effect.andThen(
              input.actor.businessUnitId === input.businessUnitId
                ? Effect.void
                : Effect.fail(
                    new InvitationPolicyError({
                      message:
                        "Company administrators can manage only their own business unit",
                    })
                  )
            )
          ),
        authorizeRevokeInvite: (input) =>
          requirePermission(
            input.actor,
            "company.invitations.manage",
            "You do not have permission to manage company invitations."
          ).pipe(
            Effect.andThen(
              input.actor.businessUnitId === input.intent.businessUnitId
                ? Effect.void
                : Effect.fail(
                    new InvitationPolicyError({
                      message:
                        "Company administrators can manage invitations only for their own business unit",
                    })
                  )
            )
          ),
      });
    })
  );
}
