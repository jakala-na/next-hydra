import { expect } from "@repo/e2e-testing";
import type { Page } from "@repo/e2e-testing";

export function shopifyFixture(name: string): string {
  // oxlint-disable-next-line effecttsgo/process-env -- Playwright owns fixture configuration.
  const value = process.env[name];
  if (!value) {
    throw new Error(`Set ${name} for the Shopify company browser tests.`);
  }
  return value;
}

export const purchasingLocation = () =>
  shopifyFixture("E2E_SHOPIFY_COMPANY_LOCATION");

export async function selectPurchasingLocation(page: Page): Promise<void> {
  const location = purchasingLocation();
  const switcher = page.getByRole("group", { name: "Company switcher" });
  const selected = switcher.getByText(location, { exact: true });
  await expect(switcher).toBeVisible();
  if (!(await selected.isVisible())) {
    await switcher.getByRole("button").click();
    await page.getByRole("menuitem", { exact: true, name: location }).click();
  }
  await expect(selected).toBeVisible();
}
