import {
  CommerceBusinessUnitId,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import { CurrencyCode } from "@repo/commerce-core/domain/money";
import {
  cartCookieName,
  cartCookiePattern,
} from "@repo/commerce-core/lib/current-cart/cookie";
import { CommerceLocale, Store, StoreKey } from "@repo/commerce-core/store";
import { describe, expect, test } from "vitest";

import {
  decodeAnonymousCartCookie,
  encodeAnonymousCartCookie,
  getAnonymousCartIdFromCookieValue,
  makeAnonymousCartCookie,
} from "./anonymous-cart-cookies";

const store = new Store({
  currency: CurrencyCode.make("USD"),
  locale: CommerceLocale.make("en-US"),
  storeKey: StoreKey.make("default-store"),
});

describe("anonymous cart cookies", () => {
  test("encodes a schema-backed cart cookie with store, locale, currency, and cart id", () => {
    const cookie = makeAnonymousCartCookie({
      cartId: "cart-1",
      store,
    });

    const encoded = encodeAnonymousCartCookie(cookie);
    const decoded = decodeAnonymousCartCookie(encoded);

    expect(encoded).not.toContain('"');
    expect(decoded).toMatchObject({
      cartId: "cart-1",
      currency: "USD",
      locale: "en-US",
      storeKey: "default-store",
    });
  });

  test("returns the cart id only when the cookie matches the current cart context", () => {
    const encoded = encodeAnonymousCartCookie(
      makeAnonymousCartCookie({
        cartId: "cart-1",
        store,
      })
    );

    expect(getAnonymousCartIdFromCookieValue(encoded, store)).toBe("cart-1");
    expect(
      getAnonymousCartIdFromCookieValue(
        encoded,
        new Store({
          currency: CurrencyCode.make("EUR"),
          locale: store.locale,
          storeKey: store.storeKey,
        })
      )
    ).toBeNull();
    expect(
      getAnonymousCartIdFromCookieValue(
        encoded,
        new Store({
          currency: store.currency,
          locale: CommerceLocale.make("en-GB"),
          storeKey: store.storeKey,
        })
      )
    ).toBeNull();
    expect(
      getAnonymousCartIdFromCookieValue(
        encoded,
        new Store({
          currency: store.currency,
          locale: store.locale,
          storeKey: StoreKey.make("de-fr-uk"),
        })
      )
    ).toBeNull();
  });

  test("ignores malformed cart cookie values", () => {
    expect(getAnonymousCartIdFromCookieValue("not-json", store)).toBeNull();
    expect(getAnonymousCartIdFromCookieValue("", store)).toBeNull();
    expect(getAnonymousCartIdFromCookieValue(undefined, store)).toBeNull();
  });

  test("keeps company carts separate by customer and business unit", () => {
    const buyer = {
      customerId: CommerceCustomerId.make("customer-123"),
      businessUnitId: CommerceBusinessUnitId.make("location-23"),
    };
    const name = cartCookieName(store, buyer);
    expect(name).toBe(cartCookieName(store, { ...buyer }));
    expect(name).not.toContain(buyer.customerId);
    expect(name).not.toContain(buyer.businessUnitId);
    const names = [
      name,
      cartCookieName(store),
      cartCookieName(store, {
        ...buyer,
        customerId: CommerceCustomerId.make("other"),
      }),
      cartCookieName(store, {
        ...buyer,
        businessUnitId: CommerceBusinessUnitId.make("other"),
      }),
    ];
    expect(new Set(names).size).toBe(names.length);
    for (const value of names) {
      expect(value).toMatch(cartCookiePattern);
    }
  });

  test("cart names distinguish Stores, currencies and locale-bound contexts", () => {
    const name = cartCookieName(store);
    expect(
      cartCookieName({
        locale: store.locale,
        storeKey: store.storeKey,
        currency: CurrencyCode.make("CAD"),
      })
    ).not.toBe(name);
    expect(
      cartCookieName({
        locale: store.locale,
        currency: store.currency,
        storeKey: StoreKey.make("us:atlas"),
      })
    ).not.toMatch(/[(): ]/u);
    const second = {
      currency: store.currency,
      storeKey: store.storeKey,
      locale: CommerceLocale.make("fr-CA"),
    };
    const locales = [store, second];
    expect(cartCookieName(store, undefined, locales)).not.toBe(
      cartCookieName(second, undefined, locales)
    );
  });
});
