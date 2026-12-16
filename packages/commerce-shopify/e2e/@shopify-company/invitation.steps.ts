import { randomUUID } from "node:crypto";

import { Given, Then, When } from "@repo/e2e-testing";
import type { Page } from "@repo/e2e-testing";

// oxlint-disable-next-line import/no-empty-named-blocks, unicorn/require-module-specifiers -- Adds these fixtures to the step types.
import type {} from "../../../auth-contract/e2e/auth-context";
import { parseCompanyMemberName } from "../../../company-registration/e2e/company-member-name";
// oxlint-disable-next-line import/no-empty-named-blocks, unicorn/require-module-specifiers -- Adds these fixtures to the step types.
import type {} from "../../../company-registration/e2e/fixtures";
import type { CompanyMemberInviteeReference } from "../../../company-registration/e2e/registration-scenario";
import { purchasingLocation, shopifyFixture } from "./company-fixtures";

const invitees = new WeakMap<
  Page,
  Map<string, CompanyMemberInviteeReference>
>();
const inviteeFor = (page: Page, name: string) => {
  const invitee = invitees.get(page)?.get(name);
  if (!invitee) {
    throw new Error("No buyer has been invited in this scenario.");
  }
  return invitee;
};

Given("I am signed in as the company administrator", async ({ page }) => {
  await page
    .context()
    .setStorageState(shopifyFixture("E2E_SHOPIFY_COMPANY_ADMIN_STORAGE_STATE"));
  await page.goto("/en-US/company");
});

When(
  "I invite {string} as a Buyer",
  async ({ auth, companyMemberInvitations, page }, name: string) => {
    const invitee = {
      ...parseCompanyMemberName(name),
      email: auth.emailAddressFor(`shopify-invite-${randomUUID()}`),
      roles: ["Buyer"] as const,
    };
    await page.goto("/en-US/account/members");
    await companyMemberInvitations.invite(invitee);
    const records =
      invitees.get(page) ?? new Map<string, CompanyMemberInviteeReference>();
    records.set(name, invitee);
    invitees.set(page, records);
  }
);

Then(
  "a pending Company Member Invitation is shown for {string}",
  async ({ companyMemberInvitations, page }, name: string) => {
    await companyMemberInvitations.expectPendingInvitation(
      inviteeFor(page, name)
    );
  }
);

When(
  "the invited person {string} accepts their invitation",
  async ({ auth, browser, page }, name: string) => {
    const context = await browser.newContext();
    try {
      await auth.acceptPendingInvitation(
        name,
        inviteeFor(page, name),
        await context.newPage()
      );
    } finally {
      await context.close();
    }
  }
);

Then(
  "the Company Member {string} belongs to the selected location as a Buyer",
  async ({ companyMemberInvitations, page }, name: string) => {
    await companyMemberInvitations.expectCompanyMember(
      inviteeFor(page, name),
      purchasingLocation(),
      ["Buyer"]
    );
  }
);
