import { expect, it } from "@effect/vitest";
import type { NextCookieStore } from "@repo/actions/next-request";
import { PURCHASING_CONTEXT_COOKIE_NAME } from "@repo/commerce-core/commerce-context/purchasing-context-cookie";
import { CartId } from "@repo/commerce-core/domain/cart";
import { ANONYMOUS_CART_COOKIE_NAME } from "@repo/commerce-core/lib/cart/utils/anonymous-cart-cookies";
import { Effect } from "effect";

import { BUSINESS_UNIT_COOKIE_NAME } from "./business-unit-cookie";
import { makeCompanyPurchasingRequest } from "./request";

const cookieStore = () => {
  const values = new Map<string, string>();
  const store: NextCookieStore = {
    delete: (name) => {
      values.delete(name);
    },
    get: (name) => {
      const value = values.get(name);
      return value === undefined ? undefined : { value };
    },
    set: (name, value) => {
      values.set(name, value);
    },
  };
  return { store, values };
};

it.effect(
  "retains anonymous cart authority before a company buyer signs in",
  () =>
    Effect.gen(function* () {
      const { store, values } = cookieStore();
      const first = yield* makeCompanyPurchasingRequest(
        "en-US",
        store,
        undefined
      );
      yield* first.currentCartCookie.set(CartId.make("guest-cart"));
      expect(values.has(ANONYMOUS_CART_COOKIE_NAME)).toBeTruthy();
      const next = yield* makeCompanyPurchasingRequest(
        "en-US",
        store,
        undefined
      );
      expect(next.context).toMatchObject({
        _tag: "AnonymousCommerceContextRequest",
        anonymousCartId: "guest-cart",
      });
      yield* next.currentCartCookie.clear();
      const cleared = yield* makeCompanyPurchasingRequest(
        "en-US",
        store,
        undefined
      );
      expect(cleared.context).toMatchObject({ anonymousCartId: undefined });
    })
);

it.effect(
  "uses the requested company context independently of the B2C selector",
  () =>
    Effect.gen(function* () {
      const { store, values } = cookieStore();
      values.set(BUSINESS_UNIT_COOKIE_NAME, "selected-company");
      values.set(PURCHASING_CONTEXT_COOKIE_NAME, "personal");
      const request = yield* makeCompanyPurchasingRequest(
        "en-US",
        store,
        "signed-in-user"
      );
      expect(request.context).toMatchObject({
        _tag: "CustomerCommerceContextRequest",
        authUserId: "signed-in-user",
        businessUnitId: "selected-company",
      });
    })
);
