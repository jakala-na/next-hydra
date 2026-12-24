/* oxlint-disable eslint/class-methods-use-this -- The browser-compatible ResizeObserver test double implements required no-op instance methods. */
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
import { NextIntlClientProvider } from "@repo/i18n";
import { getMessageCatalog } from "@repo/i18n/catalog";
import { Effect, Layer, ManagedRuntime, Redacted, Schema } from "effect";
import { act } from "react";
import { createRoot } from "react-dom/client";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  CustomerAccountMemberInvitation,
  CustomerAccountMembers,
  CustomerAccountInvitationId,
} from "../services/customer-account-members";
import type { InviteCustomerAccountMemberInput } from "../services/customer-account-members";
import { inviteCompanyMemberFailureMessageKey } from "./action-contract";
import type { InviteCompanyMemberAction } from "./action-contract";
import { CompanyMemberInvitationForm } from "./company-member-invitation-form";
import { makeCustomerAccountProcedures } from "./procedures";

const messages = getMessageCatalog("en-US");

const roots: ReturnType<typeof createRoot>[] = [];
type InvitationIssue = (
  input: InviteCustomerAccountMemberInput
) => Effect.Effect<CustomerAccountMemberInvitation>;

const makeInvitationAction = () => {
  const invite = vi.fn<InvitationIssue>((input) =>
    Effect.succeed(
      new CustomerAccountMemberInvitation({
        expiresAt: Schema.decodeSync(Schema.DateFromString)(
          "2026-09-24T12:00:00.000Z"
        ),
        invitationId: CustomerAccountInvitationId.make("invitation-1"),
        inviteeEmail: input.inviteeEmail,
      })
    )
  );
  const members = CustomerAccountMembers.of({
    cancelInvitation: () => Effect.die("not used"),
    invite,
    isMemberProvisioning: () => Effect.succeed(false),
    listInvitations: () => Effect.die("not used"),
    projectMemberIdentity: () => Effect.void,
    reissueInvitation: () => Effect.die("not used"),
    removeMemberIdentity: () => Effect.void,
  });
  const runtime = ManagedRuntime.make(
    Layer.succeed(CustomerAccountMembers, members)
  );
  const customerId = CommerceCustomerId.make("customer-1");
  const principal = new CustomerCommercePrincipal({
    authUserId: AuthUserId.make("auth-admin-1"),
    businessUnitId: CommerceBusinessUnitId.make("business-unit-1"),
    businessUnitKey: CommerceBusinessUnitKey.make("company-1"),
    customerId,
    roles: ["admin", "buyer"],
  });
  const commerceContext = CommerceContext.of({
    customerPrincipal: () => Effect.succeed(principal),
    customerProfile: () =>
      Effect.succeed(
        new CommerceCustomerProfile({
          customerId,
          email: Redacted.make("administrator@example.com", {
            label: "email",
          }),
        })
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
  const { inviteCompanyMemberProcedure } =
    makeCustomerAccountProcedures(actions);
  const action = inviteCompanyMemberProcedure.toFormAction({
    getFailureMessage: (error) =>
      messages.web.customerArea.errors[
        inviteCompanyMemberFailureMessageKey(error)
      ],
  });

  return { action, invite };
};

const renderForm = (action: InviteCompanyMemberAction) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  act(() => {
    root.render(
      <NextIntlClientProvider locale="en-US" messages={messages}>
        <CompanyMemberInvitationForm canInvite inviteAction={action} />
      </NextIntlClientProvider>
    );
  });

  const email = container.querySelector("#company-member-email");
  const firstName = container.querySelector("#company-member-first-name");
  const form = container.querySelector("form");
  const lastName = container.querySelector("#company-member-last-name");
  if (
    !(email instanceof HTMLInputElement) ||
    !(firstName instanceof HTMLInputElement) ||
    !(lastName instanceof HTMLInputElement) ||
    !(form instanceof HTMLFormElement)
  ) {
    throw new TypeError("Expected the customer invitation form to render");
  }

  return { container, email, firstName, form, lastName };
};

describe(CompanyMemberInvitationForm, () => {
  beforeAll(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        readonly disconnect = () => {};
        readonly observe = () => {};
        readonly unobserve = () => {};
      }
    );
  });

  afterEach(() => {
    act(() => {
      for (const root of roots.splice(0)) {
        root.unmount();
      }
    });
    document.body.replaceChildren();
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("submits the rendered role controls through the customer invitation procedure", async () => {
    const { action, invite } = makeInvitationAction();
    const { container, email, firstName, form, lastName } = renderForm(action);
    firstName.value = "Ada";
    lastName.value = "Lovelace";
    email.value = "new.member@example.com";
    const approver = container.querySelector("#company-member-role-approver");
    if (!(approver instanceof HTMLButtonElement)) {
      throw new TypeError("Expected the Approver role control to render");
    }

    act(() => {
      approver.click();
    });
    act(() => {
      form.requestSubmit();
    });

    await vi.waitFor(() => {
      expect(invite).toHaveBeenCalledOnce();
      expect(container.textContent).toContain(
        "An invitation was sent to new.member@example.com."
      );
    });
    const [input] = invite.mock.calls[0] ?? [];
    expect(input?.roles).toStrictEqual(["buyer", "approver"]);
    expect(
      input === undefined
        ? undefined
        : {
            firstName: Redacted.value(input.inviteeName.firstName),
            lastName: Redacted.value(input.inviteeName.lastName),
          }
    ).toStrictEqual({ firstName: "Ada", lastName: "Lovelace" });
  });

  it("shows role-specific guidance when no company role is selected", async () => {
    const { action, invite } = makeInvitationAction();
    const { container, email, firstName, form, lastName } = renderForm(action);
    firstName.value = "Ada";
    lastName.value = "Lovelace";
    email.value = "new.member@example.com";
    const buyer = container.querySelector("#company-member-role-buyer");
    if (!(buyer instanceof HTMLButtonElement)) {
      throw new TypeError("Expected the Buyer role control to render");
    }

    act(() => {
      buyer.click();
    });
    act(() => {
      form.requestSubmit();
    });

    await vi.waitFor(() => {
      expect(container.textContent).toContain(
        "Select at least one company role."
      );
    });
    expect(invite).not.toHaveBeenCalled();
  });
});
