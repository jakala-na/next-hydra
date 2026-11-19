/*{% echo imports %}*/
import { expect } from "@playwright/test";

import { RegistrationApiDriver } from "../../packages/company-registration/e2e/drivers/registration-api.driver";
import { test } from "./composition";

test("A Merchant Center reviewer approves a company registration", async ({
  browser,
  apiRequest,
  registration,
  registrationTestData,
}) => {
  // The installed custom application is served through Merchant Center.
  const approvalsUrl = URL.parse(process.env.E2E_MC_APPROVALS_URL ?? "");
  const storageState = process.env.E2E_MC_STORAGE_STATE;
  if (
    approvalsUrl?.protocol !== "https:" ||
    !/^mc\.[a-z0-9.-]+\.commercetools\.com$/u.test(approvalsUrl.hostname) ||
    !approvalsUrl.pathname.endsWith("/approvals") ||
    !storageState
  ) {
    throw new Error(
      "Configure E2E_MC_APPROVALS_URL and E2E_MC_STORAGE_STATE for the Merchant Center sandbox."
    );
  }

  const context = await browser.newContext({ storageState });
  try {
    const companyName = registrationTestData.uniqueId("merchant-review");
    const email = registrationTestData.uniqueEmail("merchant-review");
    const registrationId = await new RegistrationApiDriver(apiRequest).submit({
      companyName,
      email,
    });
    registration.trackRegistration({ email, registrationId });

    const page = await context.newPage();
    approvalsUrl.searchParams.set("registrationId", registrationId);
    await page.goto(approvalsUrl.href);
    await expect(page.getByText(email, { exact: true })).toBeVisible();
    await page
      .getByRole("button", { name: "Approve registration", exact: true })
      .click();
    await expect(page.getByText("Approved", { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText("Invitation", { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});
