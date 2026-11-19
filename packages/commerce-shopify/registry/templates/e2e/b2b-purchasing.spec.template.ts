/*{% echo imports %}*/
import { expect } from "@playwright/test";
import { CartDriver } from "@repo/commerce-core/e2e/drivers/cart.driver";
import { ProductDriver } from "@repo/commerce-core/e2e/drivers/product.driver";

import { HostedCheckoutDriver } from "../../packages/commerce-shopify/e2e/hosted-checkout.driver";
import { test } from "./composition";

test("A company buyer selects a location and reaches Shopify Checkout as that buyer", async ({
  browser,
  baseURL,
}) => {
  const storageState = process.env.E2E_SHOPIFY_COMPANY_STORAGE_STATE;
  const location = process.env.E2E_SHOPIFY_COMPANY_LOCATION;
  const buyerEmail = process.env.E2E_SHOPIFY_COMPANY_BUYER_EMAIL;
  const productSlug = process.env.E2E_SHOPIFY_COMPANY_PRODUCT_SLUG;
  if (!baseURL || !storageState || !location || !buyerEmail || !productSlug) {
    throw new Error(
      "Configure the Shopify company buyer and product fixtures before running the B2B suite."
    );
  }
  const context = await browser.newContext({ baseURL, storageState });
  try {
    // Require the real Shopify OAuth round trip even when the identity-provider session was saved.
    await context.clearCookies({
      name: /^shopify-(?:cart$|customer\.|account\.|checkout\.)/u,
    });
    const page = await context.newPage();
    const checkout = new HostedCheckoutDriver(
      page,
      process.env.E2E_SHOPIFY_CHECKOUT_ORIGIN
    );
    await Promise.all([
      page.waitForRequest((request) => {
        const url = new URL(request.url());
        return (
          url.origin === new URL(baseURL).origin &&
          url.pathname === "/account/authorize"
        );
      }),
      page.goto("/en-US/company"),
    ]);

    const switcher = page.getByRole("group", { name: "Company switcher" });
    await switcher.getByRole("button").click();
    await page.getByRole("menuitem").filter({ hasText: location }).click();
    await expect(switcher.getByText(location, { exact: true })).toBeVisible();
    await page.goto(`/en-US/products/${encodeURIComponent(productSlug)}`);
    const name = "Trail jacket";
    await expect(
      page.getByRole("heading", { name, exact: true })
    ).toBeVisible();

    const product = new ProductDriver(page);
    const options = new Map([
      ["Size", "M"],
      ["Color", "Red"],
    ]);
    await product.selectVariant(options);
    await product.addSelectedVariantToCart(1);
    const cart = new CartDriver(page);
    await cart.expectOpenWithProduct(1, name);
    await cart.startCheckout();
    await checkout.expectVariant(name, 1, options);
    await checkout.expectCustomerEmail(buyerEmail);
  } finally {
    await context.close();
  }
});
