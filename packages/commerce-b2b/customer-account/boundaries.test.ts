import { ActionClient, ActionMiddleware } from "@repo/actions";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceCustomerId,
  CommerceCustomerProfile,
} from "@repo/commerce-core/domain/commerce-account";
import {
  AuthUserId,
  CustomerCommercePrincipal,
} from "@repo/commerce-core/domain/commerce-request-context";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { CommerceLocale, resolveStore } from "@repo/commerce-core/store";
import { Effect, Layer, ManagedRuntime, Redacted, Schema } from "effect";
import { describe, expect, it, vi } from "vitest";

import {
  CompanyMemberInvitationNotFound,
  CustomerAccountMemberInvitation,
  CustomerAccountMemberProvisioned,
  CustomerAccountMembers,
  CustomerAccountInvitationId,
  InvitationIssueOutcomeUnknown,
  InvitationProviderFailure,
} from "../services/customer-account-members";
import { inviteCompanyMemberFailureMessageKey } from "./action-contract";
import { makeCompanyInvitationProcedures } from "./procedures";

const customerId = CommerceCustomerId.make("customer-1");
const businessUnitId = CommerceBusinessUnitId.make("business-unit-1");
const profileEmail = Redacted.make("administrator@example.com", {
  label: "email",
});

type InvitationIssue = CustomerAccountMembers["Service"]["invite"];

interface HarnessOptions {
  readonly cancel?: CustomerAccountMembers["Service"]["cancelInvitation"];
  readonly issue?: InvitationIssue;
  readonly allowedRoles?: readonly string[];
}

const defaultIssue: InvitationIssue = (input) =>
  Effect.succeed(
    new CustomerAccountMemberInvitation({
      expiresAt: Schema.decodeSync(Schema.DateFromString)(
        "2026-09-24T12:00:00.000Z"
      ),
      invitationId: CustomerAccountInvitationId.make("invitation-1"),
      inviteeEmail: input.inviteeEmail,
    })
  );

const makeHarness = (options: HarnessOptions = {}) => {
  const issue = options.issue ?? defaultIssue;
  const issueInvitation = vi.fn<InvitationIssue>(issue);
  const members = CustomerAccountMembers.of({
    cancelInvitation: options.cancel ?? (() => Effect.die("not used")),
    invite: issueInvitation,
    isMemberProvisioning: () => Effect.succeed(false),
    listInvitations: () => Effect.die("not used"),
    projectMemberIdentity: () => Effect.void,
    reissueInvitation: () => Effect.die("not used"),
    removeMemberIdentity: () => Effect.void,
  });
  const runtime = ManagedRuntime.make(
    Layer.mergeAll(Layer.succeed(CustomerAccountMembers, members))
  );
  const principal = new CustomerCommercePrincipal({
    authUserId: AuthUserId.make("auth-user-1"),
    businessUnitId,
    businessUnitKey: CommerceBusinessUnitKey.make("business-unit-key-1"),
    customerId,
    roles: ["admin", "buyer"],
  });
  const commerceContext = CommerceContext.of({
    customerPrincipal: () => Effect.succeed(principal),
    customerProfile: () =>
      Effect.succeed(
        new CommerceCustomerProfile({ customerId, email: profileEmail })
      ),
    principal,
    store: resolveStore({ locale: CommerceLocale.make("en-US") }),
  });
  const actions = ActionClient.make(runtime)
    .use(
      ActionMiddleware.context(() =>
        Effect.succeed({ locale: "en-US" as const })
      )
    )
    .provide(() => Layer.succeed(CommerceContext, commerceContext));
  const {
    cancelCompanyMemberInvitationProcedure,
    inviteCompanyMemberProcedure,
  } = makeCompanyInvitationProcedures(actions, {
    allowedRoles: options.allowedRoles ?? ["admin", "approver", "buyer"],
  });

  return {
    action: inviteCompanyMemberProcedure.toFormAction({
      getFailureMessage: (error) =>
        `Localized ${inviteCompanyMemberFailureMessageKey(error)}`,
    }),
    cancelAction: cancelCompanyMemberInvitationProcedure.toFormAction({
      getFailureMessage: (error) =>
        `Localized ${inviteCompanyMemberFailureMessageKey(error)}`,
    }),
    issueInvitation,
  };
};

const invitationForm = (
  email: string,
  roles: readonly ("admin" | "approver" | "buyer")[] = ["buyer"]
) => {
  const formData = new FormData();
  formData.set("firstName", "Ada");
  formData.set("lastName", "Lovelace");
  formData.set("email", email);
  for (const role of roles) {
    formData.append(`roles[${role}]`, role);
  }
  return formData;
};

describe("Customer account invitation boundaries", () => {
  it("rejects tampered role selections before issuing a Buyer-only invitation", async () => {
    const harness = makeHarness({ allowedRoles: ["buyer"] });
    const result = await harness.action(
      null,
      invitationForm("new.user@example.com", ["admin", "buyer"])
    );
    expect(result).toMatchObject({
      _tag: "Failure",
      failure: { error: { _tag: "InvitationPolicyError" } },
    });
    expect(harness.issueInvitation).not.toHaveBeenCalled();
    const buyer = await harness.action(
      null,
      invitationForm("new.user@example.com", ["buyer"])
    );
    expect(buyer._tag).toBe("Success");
    expect(harness.issueInvitation).toHaveBeenCalledOnce();
  });

  it("lets an administrator invite a user with multiple company roles", async () => {
    const harness = makeHarness();

    const result = await harness.action(
      null,
      invitationForm("new.user@example.com", ["buyer", "approver"])
    );

    expect(result).toStrictEqual({
      _tag: "Success",
      success: {
        invitationId: "invitation-1",
        inviteeEmail: "new.user@example.com",
        outcome: "invitation_sent",
      },
    });
    const [invitationInput] = harness.issueInvitation.mock.calls[0] ?? [];
    expect(
      invitationInput === undefined
        ? undefined
        : {
            actor: invitationInput.actor,
            email: Redacted.value(invitationInput.inviteeEmail),
            firstName: Redacted.value(invitationInput.inviteeName.firstName),
            lastName: Redacted.value(invitationInput.inviteeName.lastName),
            roles: invitationInput.roles,
          }
    ).toMatchObject({
      actor: {
        authUserId: "auth-user-1",
        businessUnitId: "business-unit-1",
        roles: ["admin", "buyer"],
      },
      email: "new.user@example.com",
      firstName: "Ada",
      lastName: "Lovelace",
      roles: ["buyer", "approver"],
    });
  });

  it("reports an existing identity as added without an invitation id", async () => {
    const harness = makeHarness({
      issue: (input) =>
        Effect.succeed(
          new CustomerAccountMemberProvisioned({
            customerId: CommerceCustomerId.make("customer-existing-1"),
            inviteeEmail: input.inviteeEmail,
          })
        ),
    });

    const result = await harness.action(
      null,
      invitationForm("existing.user@example.com", ["buyer"])
    );

    expect(result).toStrictEqual({
      _tag: "Success",
      success: {
        inviteeEmail: "existing.user@example.com",
        outcome: "member_added",
      },
    });
  });

  it("requires at least one company role", async () => {
    const harness = makeHarness();

    const result = await harness.action(
      null,
      invitationForm("new.user@example.com", [])
    );

    expect(result).toMatchObject({
      _tag: "Failure",
      failure: {
        displayMessage: "Localized InputInvalidRoles",
        error: {
          _tag: "InputInvalid",
          issues: [{ path: ["roles"] }],
        },
      },
    });
    expect(harness.issueInvitation).not.toHaveBeenCalled();
  });

  it("rejects malformed invitations before calling the application port", async () => {
    const invalidHarness = makeHarness();
    const invalid = await invalidHarness.action(
      null,
      invitationForm("not-an-email")
    );
    expect(invalid).toMatchObject({
      _tag: "Failure",
      failure: {
        error: {
          _tag: "InputInvalid",
          issues: [{ path: ["email"] }],
        },
      },
    });
    expect(invalidHarness.issueInvitation).not.toHaveBeenCalled();
  });

  it("requires the invitee's first and last name", async () => {
    const harness = makeHarness();
    const formData = invitationForm("new.user@example.com");
    formData.set("firstName", "");

    const result = await harness.action(null, formData);

    expect(result).toMatchObject({
      _tag: "Failure",
      failure: {
        displayMessage: "Localized InputInvalidName",
        error: {
          _tag: "InputInvalid",
          issues: [{ path: ["firstName"] }],
        },
      },
    });
    expect(harness.issueInvitation).not.toHaveBeenCalled();
  });

  it("does not expose provider failure causes through the action", async () => {
    const harness = makeHarness({
      issue: () =>
        Effect.fail(
          new InvitationProviderFailure({
            cause: new Error("provider secret"),
            message: "provider diagnostic",
            operation: "issue",
          })
        ),
    });

    const result = await harness.action(
      null,
      invitationForm("new.user@example.com")
    );

    expect(result).toMatchObject({
      _tag: "Failure",
      failure: {
        displayMessage: "Localized InvitationProviderFailure",
        error: { _tag: "InvitationProviderFailure" },
      },
    });
    expect(JSON.stringify(result)).not.toContain("provider secret");
    expect(JSON.stringify(result)).not.toContain("provider diagnostic");
  });

  it("does not offer a blind retry when invitation delivery is ambiguous", async () => {
    const harness = makeHarness({
      issue: () =>
        Effect.fail(
          new InvitationIssueOutcomeUnknown({
            cause: new Error("connection closed after write"),
            message: "The provider response could not be confirmed",
          })
        ),
    });

    const result = await harness.action(
      null,
      invitationForm("new.user@example.com")
    );

    expect(result).toMatchObject({
      _tag: "Failure",
      failure: {
        displayMessage: "Localized InvitationIssueOutcomeUnknown",
        error: {
          _tag: "InvitationIssueOutcomeUnknown",
          recovery: "refresh",
        },
      },
    });
    expect(JSON.stringify(result)).not.toContain("connection closed");
  });

  it("preserves an exact durable invitation not-found failure", async () => {
    const harness = makeHarness({
      cancel: () =>
        Effect.fail(
          new CompanyMemberInvitationNotFound({
            message: "Invitation does not exist",
          })
        ),
    });
    const formData = new FormData();
    formData.set("companyMemberInvitationId", "missing-invitation");

    const result = await harness.cancelAction(null, formData);

    expect(result).toMatchObject({
      _tag: "Failure",
      failure: {
        displayMessage: "Localized CompanyMemberInvitationNotFound",
        error: {
          _tag: "CompanyMemberInvitationNotFound",
          recovery: "refresh",
        },
      },
    });
  });
});
