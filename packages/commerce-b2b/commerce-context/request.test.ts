import { expect, it } from "@effect/vitest";
import type { NextCookieStore } from "@repo/actions/next-request";
import { PURCHASING_CONTEXT_COOKIE_NAME } from "@repo/commerce-core/commerce-context/purchasing-context-cookie";
import { CartId } from "@repo/commerce-core/domain/cart";
import {
  CommerceLocale,
  StoreKey,
  resolveStore,
} from "@repo/commerce-core/store";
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
      const { store } = cookieStore();
      const first = yield* makeCompanyPurchasingRequest(
        "en-US",
        store,
        undefined
      );
      yield* first.currentCartCookie.set(CartId.make("guest-cart"));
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

it.effect(
  "keeps two guest carts in one browser and clears only the selected Store",
  () =>
    Effect.gen(function* () {
      const { store: jar } = cookieStore();
      const locale = CommerceLocale.make("en-US");
      const { currency, storeKey } = resolveStore({ locale });
      const configuration = [
        {
          currency,
          locale,
          storeKey,
          isDefault: true,
          tenants: ["atlas", "summit"],
        },
        {
          currency,
          locale,
          isDefault: false,
          tenants: ["boreal"],
          storeKey: StoreKey.make("secondary"),
        },
      ];
      const visit = (tenant: string) =>
        makeCompanyPurchasingRequest("en-US", jar, undefined, {
          storeConfiguration: configuration,
          selectedStoreKey: resolveStore({ locale, tenant }, configuration)
            .storeKey,
        });
      yield* (yield* visit("atlas")).currentCartCookie.set(
        CartId.make("first")
      );
      expect((yield* visit("boreal")).context).toMatchObject({
        anonymousCartId: undefined,
      });
      yield* (yield* visit("boreal")).currentCartCookie.set(
        CartId.make("second")
      );
      expect((yield* visit("summit")).context).toMatchObject({
        anonymousCartId: "first",
      });
      yield* (yield* visit("atlas")).currentCartCookie.clear();
      expect((yield* visit("atlas")).context).toMatchObject({
        anonymousCartId: undefined,
      });
      expect((yield* visit("boreal")).context).toMatchObject({
        anonymousCartId: "second",
      });
    })
);
