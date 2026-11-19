import { expect, Given, Then, When } from "@repo/e2e-testing";
import type { Page } from "@repo/e2e-testing";
import { createJiti } from "jiti";

import type * as RegistrationDriver from "../../../../packages/company-registration/e2e/drivers/registration-api.driver";

const load = createJiti(import.meta.url);
import type {} from "../../../../packages/company-registration/e2e/fixtures";

const registrations = new WeakMap<
  Page,
  { email: string; registrationId: string }
>();

Given(
  "a company has applied to register",
  async ({ apiRequest, page, registration, registrationTestData }) => {
    const companyName = registrationTestData.uniqueId("merchant-review");
    const email = registrationTestData.uniqueEmail("merchant-review");
    // Load the HTTP contract through the same loader as the live provider fixtures.
    const { RegistrationApiDriver } = await load.import<
      typeof RegistrationDriver
    >(
      "../../../../packages/company-registration/e2e/drivers/registration-api.driver"
    );
    const registrationId = await new RegistrationApiDriver(apiRequest).submit({
      companyName,
      email,
    });
    const reference = { email, registrationId };
    registration.trackRegistration(reference);
    registrations.set(page, reference);
  }
);

When(
  "I approve the company registration in Merchant Center",
  async ({ page }) => {
    // oxlint-disable-next-line effecttsgo/process-env -- Playwright owns fixture configuration.
    const approvalsUrl = URL.parse(process.env.E2E_MC_APPROVALS_URL ?? "");
    // oxlint-disable-next-line effecttsgo/process-env -- Playwright owns fixture configuration.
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
    const reference = registrations.get(page);
    if (!reference)
      throw new Error("The scenario has no company registration.");

    await page.context().setStorageState(storageState);
    approvalsUrl.searchParams.set("registrationId", reference.registrationId);
    await page.goto(approvalsUrl.href);
    await expect(
      page.getByText(reference.email, { exact: true })
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Approve registration", exact: true })
      .click();
  }
);

Then(
  "the registration is approved and awaiting onboarding",
  async ({ page }) => {
    await expect(page.getByText("Approved", { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText("Invitation", { exact: true })).toBeVisible();
  }
);
