import { CartDriver } from "@repo/commerce-core/e2e/drivers/cart.driver";
import { ProductDriver } from "@repo/commerce-core/e2e/drivers/product.driver";
import { expect, Given, Then, When } from "@repo/e2e-testing";
import type { DataTable, Page } from "@repo/e2e-testing";

import { HostedCheckoutDriver } from "../hosted-checkout.driver";
import { selectPurchasingLocation, shopifyFixture } from "./company-fixtures";

function options(table: DataTable): ReadonlyMap<string, string> {
  return new Map(
    table.rows().map(([name, value]) => {
      if (!name || !value) {
        throw new Error(
          "Each product variant option needs a name and a value."
        );
      }
      return [name, value];
    })
  );
}

const hostedCheckout = (page: Page) =>
  new HostedCheckoutDriver(
    page,
    // oxlint-disable-next-line effecttsgo/process-env -- Playwright owns fixture configuration.
    process.env.E2E_SHOPIFY_CHECKOUT_ORIGIN
  );

Given(
  "I am signed in as the company buyer through Shopify",
  async ({ page, baseURL }) => {
    const context = page.context();
    await context.setStorageState(
      shopifyFixture("E2E_SHOPIFY_COMPANY_STORAGE_STATE")
    );
    await context.clearCookies({
      name: /^shopify-(?:cart$|customer\.|account\.|checkout\.)/u,
    });
    await Promise.all([
      page.waitForRequest((request) => {
        const url = new URL(request.url());
        return Boolean(
          baseURL &&
          url.origin === new URL(baseURL).origin &&
          url.pathname === "/account/authorize"
        );
      }),
      page.goto("/en-US/company"),
    ]);
  }
);

When("I select the company's purchasing location", async ({ page }) => {
  await selectPurchasingLocation(page);
});

When(
  "I open the Product Detail Page for {string}",
  async ({ page }, name: string) => {
    const slug = shopifyFixture("E2E_SHOPIFY_COMPANY_PRODUCT_SLUG");
    await page.goto(`/en-US/products/${encodeURIComponent(slug)}`);
    await expect(
      page.getByRole("heading", { exact: true, name })
    ).toBeVisible();
  }
);

When(
  "the buyer selects the Product Variant with attributes:",
  async ({ page }, table: DataTable) => {
    await new ProductDriver(page).selectVariant(options(table));
  }
);

When(
  "the buyer adds {int} unit of the selected Product Variant to their Cart",
  async ({ page }, quantity: number) => {
    await new ProductDriver(page).addSelectedVariantToCart(quantity);
  }
);

Then(
  "the Cart is open with {int} unit of Product {string}",
  async ({ page }, quantity: number, name: string) => {
    await new CartDriver(page).expectOpenWithProduct(quantity, name);
  }
);

When("I proceed to Checkout from the Cart", async ({ page }) => {
  await new CartDriver(page).startCheckout();
});

Then(
  "Shopify Checkout shows {int} unit of Product {string} with options:",
  async ({ page }, quantity: number, name: string, table: DataTable) => {
    await hostedCheckout(page).expectVariant(name, quantity, options(table));
  }
);

Then("Shopify Checkout shows the company buyer's email", async ({ page }) => {
  await hostedCheckout(page).expectCustomerEmail(
    shopifyFixture("E2E_SHOPIFY_COMPANY_BUYER_EMAIL")
  );
});
