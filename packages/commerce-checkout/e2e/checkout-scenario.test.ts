import { CartId } from "@repo/commerce-core/domain/cart";
import { CurrencyCode } from "@repo/commerce-core/domain/money";
import {
  encodeAnonymousCartCookie,
  makeAnonymousCartCookie,
} from "@repo/commerce-core/lib/cart/utils/anonymous-cart-cookies";
import { cartCookieName } from "@repo/commerce-core/lib/current-cart/cookie";
import { CommerceLocale, Store, StoreKey } from "@repo/commerce-core/store";
/* oxlint-disable typescript/promise-function-async -- Test doubles return already-settled promises to implement asynchronous browser and cleanup ports. */
import { describe, expect, it } from "vitest";

import { CheckoutScenario } from "./checkout-scenario";

const anonymousCartCookie = (cartId: string, key = "default-store") => {
  const store = new Store({
    currency: CurrencyCode.make("USD"),
    locale: CommerceLocale.make("en-US"),
    storeKey: StoreKey.make(key),
  });
  return {
    name: cartCookieName(store),
    value: encodeAnonymousCartCookie(
      makeAnonymousCartCookie({ cartId, store })
    ),
  };
};

describe(CheckoutScenario, () => {
  it("inspects and cleans up only the selected Store when multiple carts are present", async () => {
    const seen: string[] = [];
    const scenario = new CheckoutScenario({
      deleteCart: (id) => {
        seen.push(`delete ${id}`);
        return Promise.resolve();
      },
      expectCardNotAuthorized: (id) => {
        seen.push(`inspect ${id}`);
        return Promise.resolve();
      },
      page: {
        context: () => ({
          cookies: () =>
            Promise.resolve([
              anonymousCartCookie("a"),
              anonymousCartCookie("b", "second"),
            ]),
        }),
      },
    });
    scenario.defineStore({ key: "second", currency: "USD", locale: "en-US" });
    await scenario.expectCardNotAuthorized();
    await scenario.dispose();
    expect(seen).toEqual(["inspect b", "delete b"]);
  });
  it("cleans the current anonymous Cart and its Payments during teardown", async () => {
    const cleanup: string[] = [];
    const scenario = new CheckoutScenario({
      deleteCart: (cartId) => {
        cleanup.push(`cart:${cartId}`);
        return Promise.resolve();
      },
      deletePayments: (cartId) => {
        cleanup.push(`payments:${cartId}`);
        return Promise.resolve();
      },
      page: {
        context: () => ({
          cookies: () => Promise.resolve([anonymousCartCookie("cart-1")]),
        }),
      },
    });

    await scenario.dispose();
    await scenario.dispose();

    expect(cleanup).toStrictEqual(["cart:cart-1", "payments:cart-1"]);
  });

  it("cleans a remembered Cart after its browser cookie disappears", async () => {
    const deletedCartIds: string[] = [];
    let cookies = [anonymousCartCookie("cart-1")];
    const scenario = new CheckoutScenario({
      deleteCart: (cartId) => {
        deletedCartIds.push(cartId);
        return Promise.resolve();
      },
      page: {
        context: () => ({ cookies: () => Promise.resolve(cookies) }),
      },
    });

    await scenario.observeAnonymousCart();
    cookies = [];
    await scenario.dispose();

    expect(deletedCartIds).toStrictEqual(["cart-1"]);
  });

  it("cleans Payments for a remembered authenticated Cart", async () => {
    const deletedPaymentCartIds: string[] = [];
    const scenario = new CheckoutScenario({
      deleteCart: () => Promise.resolve(),
      deletePayments: (cartId) => {
        deletedPaymentCartIds.push(cartId);
        return Promise.resolve();
      },
      page: {
        context: () => ({ cookies: () => Promise.resolve([]) }),
      },
    });

    scenario.rememberCart(CartId.make("business-unit-cart-1"));
    await scenario.dispose();

    expect(deletedPaymentCartIds).toStrictEqual(["business-unit-cart-1"]);
  });

  it("inspects a remembered Card Payment after its Cart cookie disappears", async () => {
    const inspectedCartIds: string[] = [];
    const scenario = new CheckoutScenario({
      deleteCart: () => Promise.resolve(),
      expectCardNotAuthorized: (cartId) => {
        inspectedCartIds.push(cartId);
        return Promise.resolve();
      },
      page: {
        context: () => ({ cookies: () => Promise.resolve([]) }),
      },
    });

    scenario.rememberCart(CartId.make("cart-from-payment-step"));
    await scenario.expectCardNotAuthorized();

    expect(inspectedCartIds).toStrictEqual(["cart-from-payment-step"]);
  });

  it("cleans Net Terms when the provider write loses its response", async () => {
    const deleted: string[] = [];
    const scenario = new CheckoutScenario({
      deleteCart: () => Promise.resolve(),
      deleteNetTerms: (businessUnitId) => {
        deleted.push(businessUnitId);
        return Promise.resolve();
      },
      page: {
        context: () => ({ cookies: () => Promise.resolve([]) }),
      },
      setNetTerms: () => Promise.reject(new Error("response lost")),
    });

    await expect(
      scenario.setNetTerms({
        amount: "3000.00",
        businessUnitId: "business-unit-1",
        currency: "USD",
        termsInDays: 30,
      })
    ).rejects.toThrow("response lost");
    await scenario.dispose();

    expect(deleted).toStrictEqual(["business-unit-1"]);
  });

  it("cleans recorded Carts when the browser context is unavailable", async () => {
    const deleted: string[] = [];
    const scenario = new CheckoutScenario({
      deleteCart: (cartId) => {
        deleted.push(cartId);
        return Promise.resolve();
      },
      page: {
        context: () => ({
          cookies: () => Promise.reject(new Error("browser closed")),
        }),
      },
    });
    scenario.rememberCart(CartId.make("cart-1"));

    await expect(scenario.dispose()).rejects.toThrow(
      "Failed to clean up Checkout scenario resources"
    );
    expect(deleted).toStrictEqual(["cart-1"]);
  });

  it("compares Net Terms seed fields after financial activity is recorded", async () => {
    const scenario = new CheckoutScenario({
      deleteCart: () => Promise.resolve(),
      getNetTerms: () =>
        Promise.resolve({
          availableCredit: { centAmount: 300_000, currencyCode: "USD" },
          ledger: [
            {
              amount: { centAmount: 1_700_000, currencyCode: "USD" },
              direction: "debit",
              reference: "credit-authorization-1",
            },
          ],
          termsInDays: 30,
        }),
      page: {
        context: () => ({ cookies: () => Promise.resolve([]) }),
      },
    });

    await expect(
      scenario.expectNetTerms({
        amount: "3000.00",
        businessUnitId: "business-unit-1",
        currency: "USD",
        termsInDays: 30,
      })
    ).resolves.toBeUndefined();
  });
});
