import { randomUUID } from "node:crypto";

import { Given, Then, When } from "@repo/e2e-testing";
import type { Page } from "@repo/e2e-testing";

import { parseCompanyMemberName } from "../../../company-registration/e2e/company-member-name";
import { CompanyMemberInvitationsDriver } from "../../../company-registration/e2e/drivers/company-member-invitations.driver";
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
  async ({ auth, page, shopifyInvitationCleanup }, name: string) => {
    const invitee = {
      ...parseCompanyMemberName(name),
      email: auth.emailAddressFor(`shopify-invite-${randomUUID()}`),
    };
    const records = invitees.get(page) ?? new Map();
    records.set(name, invitee);
    invitees.set(page, records);
    shopifyInvitationCleanup(invitee.email);
    await page.goto("/en-US/account/members");
    await new CompanyMemberInvitationsDriver(page).invite(invitee, ["Buyer"]);
  }
);

Then(
  "a pending Company Member Invitation is shown for {string}",
  async ({ page }, name: string) => {
    await new CompanyMemberInvitationsDriver(page).expectPendingInvitation(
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
  async ({ page }, name: string) => {
    await new CompanyMemberInvitationsDriver(page).expectCompanyMember(
      inviteeFor(page, name),
      purchasingLocation(),
      ["Buyer"]
    );
  }
);
