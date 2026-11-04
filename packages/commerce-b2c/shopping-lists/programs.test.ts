import { expect, it } from "@effect/vitest";
import { AuthUserId } from "@repo/auth-contract/access-token";
import {
  AnonymousCommercePrincipal,
  B2CPurchasingPrincipal,
} from "@repo/commerce-core/domain/commerce-request-context";
import type { CommercePrincipal } from "@repo/commerce-core/domain/commerce-request-context";
import { CommerceCustomerId } from "@repo/commerce-core/domain/customer";
import { CurrencyCode } from "@repo/commerce-core/domain/money";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { ShoppingLists } from "@repo/commerce-core/services/shopping-lists";
import { CommerceLocale, Store, StoreKey } from "@repo/commerce-core/store";
import { Effect, Layer } from "effect";

import { listShoppingLists } from "./programs";

const storeKey = StoreKey.make("store");
const buyer = new B2CPurchasingPrincipal({
  authUserId: AuthUserId.make("actor"),
  customerId: CommerceCustomerId.make("buyer"),
});
const unused = () => Effect.die("Unexpected shopping-list operation");
const context = (principal: CommercePrincipal) =>
  Layer.succeed(CommerceContext, {
    principal,
    store: new Store({
      storeKey,
      currency: CurrencyCode.make("USD"),
      locale: CommerceLocale.make("en-US"),
    }),
    customerPrincipal: unused,
    customerProfile: unused,
  });
it.effect(
  "uses the authenticated Customer without company permission grants",
  () =>
    listShoppingLists({ storeKey, ownership: "mine", limit: 20 }).pipe(
      Effect.provide(
        Layer.merge(
          context(buyer),
          Layer.succeed(ShoppingLists, {
            get: unused,
            create: unused,
            update: unused,
            delete: unused,
            list: (principal) =>
              Effect.sync(() => {
                expect(principal).toEqual(buyer);
                return { items: [] };
              }),
          })
        )
      )
    )
);
it.effect("rejects an anonymous shopper before listing saved data", () =>
  Effect.gen(function* () {
    const failure = yield* listShoppingLists({
      storeKey,
      ownership: "mine",
      limit: 20,
    }).pipe(Effect.flip);
    expect(failure).toMatchObject({ reason: "accessDenied" });
  }).pipe(
    Effect.provide(
      Layer.merge(
        context(new AnonymousCommercePrincipal({})),
        Layer.succeed(ShoppingLists, {
          get: unused,
          create: unused,
          update: unused,
          delete: unused,
          list: unused,
        })
      )
    )
  )
);
