/*{% echo imports %}*/
import { randomUUID } from "node:crypto";

import { expect } from "@playwright/test";

import { CompanyMemberInvitationsDriver } from "../../packages/company-registration/e2e/drivers/company-member-invitations.driver";
import { test } from "./composition";

test("A company administrator invites a buyer who can accept and join the location", async ({
  auth,
  browser,
  baseURL,
  page,
}) => {
  const storageState = process.env.E2E_SHOPIFY_COMPANY_ADMIN_STORAGE_STATE;
  const location = process.env.E2E_SHOPIFY_COMPANY_LOCATION;
  if (!baseURL || !storageState || !location) {
    throw new Error(
      "Configure the Shopify company administrator fixture before running the invitation suite."
    );
  }

  const context = await browser.newContext({ baseURL, storageState });
  try {
    const admin = await context.newPage();
    await admin.goto("/en-US/company");
    const switcher = admin.getByRole("group", { name: "Company switcher" });
    await switcher.getByRole("button").click();
    await admin.getByRole("menuitem").filter({ hasText: location }).click();
    await expect(switcher.getByText(location, { exact: true })).toBeVisible();
    await admin.goto("/en-US/account/members");

    const invitations = new CompanyMemberInvitationsDriver(admin);
    const invitee = {
      email: auth.emailAddressFor(`shopify-invite-${randomUUID()}`),
      firstName: "Grace",
      lastName: "Hopper",
    };
    const roles = ["Buyer"] as const;
    try {
      await invitations.invite(invitee, roles);
      await invitations.expectPendingInvitation(invitee);
      await auth.acceptPendingInvitation("Grace Hopper", invitee, page);
      await invitations.expectCompanyMember(invitee, location, roles);
    } finally {
      await admin.reload();
      await expect(
        admin.getByRole("button", { name: "Send invitation" })
      ).toBeVisible();
      const action = admin
        .getByRole("row")
        .filter({ hasText: invitee.email })
        .getByRole("button", { name: /^(?:Cancel invitation|Remove)$/u });
      if (await action.isVisible()) {
        await action.click();
        await expect(action).toHaveCount(0);
      }
    }
  } finally {
    await context.close();
  }
});
