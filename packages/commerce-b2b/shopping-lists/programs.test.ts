import { expect, it } from "@effect/vitest";
import { AuthUserId } from "@repo/auth-contract/access-token";
import { PermissionAdapter } from "@repo/auth-contract/permissions";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import { CustomerCommercePrincipal } from "@repo/commerce-core/domain/commerce-request-context";
import { CurrencyCode } from "@repo/commerce-core/domain/money";
import {
  ShoppingListId,
  ShoppingListRevision,
} from "@repo/commerce-core/domain/shopping-list";
import type { ShoppingList } from "@repo/commerce-core/domain/shopping-list";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { ShoppingLists } from "@repo/commerce-core/services/shopping-lists";
import { CommerceLocale, Store, StoreKey } from "@repo/commerce-core/store";
import { Effect, Layer, Option } from "effect";

import {
  createShoppingList,
  listShoppingLists,
  updateShoppingList,
} from "./programs";

const principal = new CustomerCommercePrincipal({
  authUserId: AuthUserId.make("actor"),
  customerId: CommerceCustomerId.make("buyer"),
  businessUnitId: CommerceBusinessUnitId.make("company"),
  businessUnitKey: CommerceBusinessUnitKey.make("company-key"),
  roles: ["buyer"],
});
const storeKey = StoreKey.make("store");
const saved: ShoppingList = {
  id: ShoppingListId.make("list"),
  revision: ShoppingListRevision.make("1"),
  storeKey,
  ownership: {
    _tag: "BusinessUnit",
    businessUnitId: principal.businessUnitId,
    customerId: CommerceCustomerId.make("colleague"),
  },
  name: { en: "Shared" },
  createdAt: new Date(0),
  updatedAt: new Date(0),
  items: [],
};
const unused = () => Effect.die("Unexpected shopping-list operation");
const fixture = (allowed: readonly string[]) => {
  const checks: string[] = [];
  let writes = 0;
  const layer = Layer.mergeAll(
    Layer.succeed(CommerceContext, {
      principal,
      store: new Store({
        storeKey,
        locale: CommerceLocale.make("en-US"),
        currency: CurrencyCode.make("USD"),
      }),
      customerPrincipal: () => Effect.succeed(principal),
      customerProfile: unused,
    }),
    Layer.succeed(PermissionAdapter, {
      has: (context, permission) =>
        Effect.sync(() => {
          expect(context.scope).toEqual({
            type: "business-unit",
            id: "company",
          });
          checks.push(permission);
          return allowed.includes(permission);
        }),
    }),
    Layer.succeed(ShoppingLists, {
      list: () => Effect.succeed({ items: [] }),
      get: () => Effect.succeed(Option.some(saved)),
      create: () =>
        Effect.sync(() => {
          writes++;
          return saved;
        }),
      update: () =>
        Effect.sync(() => {
          writes++;
          return saved;
        }),
      delete: unused,
    })
  );
  return { layer, checks, writes: () => writes };
};
it.effect(
  "requires both own and other read grants for an all-company query",
  () =>
    Effect.gen(function* () {
      const source = fixture(["company.shoppingLists.readOwn"]);
      const failure = yield* listShoppingLists({
        storeKey,
        ownership: "all",
        limit: 20,
      }).pipe(Effect.provide(source.layer), Effect.flip);
      expect(failure).toMatchObject({ reason: "accessDenied" });
      expect(source.checks).toEqual([
        "company.shoppingLists.readOwn",
        "company.shoppingLists.readOthers",
      ]);
    })
);
it.effect(
  "does not let an own-list edit grant authorize another buyer's list",
  () =>
    Effect.gen(function* () {
      const source = fixture(["company.shoppingLists.updateOwn"]);
      const failure = yield* updateShoppingList({
        ...saved,
        expectedRevision: saved.revision,
        actions: [{ _tag: "SetName", locale: "en", value: "Changed" }],
      }).pipe(Effect.provide(source.layer), Effect.flip);
      expect(failure).toMatchObject({ reason: "accessDenied" });
      expect(source.writes()).toBe(0);
    })
);
it.effect("allows a buyer with the company creation grant", () =>
  Effect.gen(function* () {
    const source = fixture(["company.shoppingLists.create"]);
    yield* createShoppingList({
      storeKey,
      name: { en: "Weekly" },
      items: [],
    }).pipe(Effect.provide(source.layer));
    expect(source.writes()).toBe(1);
  })
);
