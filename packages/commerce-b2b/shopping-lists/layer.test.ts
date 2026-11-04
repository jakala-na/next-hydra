import { expect, it } from "@effect/vitest";
import { AuthUserId } from "@repo/auth-contract/access-token";
import {
  PermissionAdapter,
  PermissionCheckFailure,
} from "@repo/auth-contract/permissions";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import {
  B2CPurchasingPrincipal,
  CustomerCommercePrincipal,
} from "@repo/commerce-core/domain/commerce-request-context";
import {
  ShoppingListId,
  ShoppingListRevision,
} from "@repo/commerce-core/domain/shopping-list";
import type { ShoppingList } from "@repo/commerce-core/domain/shopping-list";
import { ShoppingLists } from "@repo/commerce-core/services/shopping-lists";
import { StoreKey } from "@repo/commerce-core/store";
import { Effect, Layer, Option } from "effect";

import { withShoppingListAuthorization } from "./layer";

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
const fixture = (
  allowed: readonly string[],
  record: Option.Option<ShoppingList> = Option.some(saved)
) => {
  const checks: {
    readonly user: string;
    readonly company: string;
    readonly permission: string;
  }[] = [];
  let writes = 0;
  const layer = withShoppingListAuthorization(
    Layer.mergeAll(
      Layer.succeed(PermissionAdapter, {
        has: (context, permission) =>
          Effect.sync(() => {
            expect(context.scope.type).toBe("business-unit");
            checks.push({
              user: context.authUserId,
              company: context.scope.id,
              permission,
            });
            return allowed.includes(permission);
          }),
      }),
      Layer.succeed(ShoppingLists, {
        list: () => Effect.succeed({ items: [] }),
        get: () => Effect.succeed(record),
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
        delete: () =>
          Effect.sync(() => {
            writes++;
          }),
      })
    )
  );
  return { layer, checks, writes: () => writes };
};
it.effect("requires both own and other read grants for all company lists", () =>
  Effect.gen(function* () {
    const source = fixture(["company.shoppingLists.readOwn"]);
    const failure = yield* Effect.gen(function* () {
      return yield* (yield* ShoppingLists).list(principal, {
        storeKey,
        ownership: "all",
        limit: 20,
      });
    }).pipe(Effect.provide(source.layer), Effect.flip);
    expect(failure).toMatchObject({ reason: "accessDenied" });
    expect(source.checks.map((entry) => entry.permission)).toEqual([
      "company.shoppingLists.readOwn",
      "company.shoppingLists.readOthers",
    ]);
  })
);
it.effect("requires an other-list edit grant for a colleague's list", () =>
  Effect.gen(function* () {
    const source = fixture(["company.shoppingLists.updateOwn"]);
    const failure = yield* Effect.gen(function* () {
      return yield* (yield* ShoppingLists).update(principal, {
        ...saved,
        expectedRevision: saved.revision,
        actions: [{ _tag: "SetName", locale: "en", value: "Changed" }],
      });
    }).pipe(Effect.provide(source.layer), Effect.flip);
    expect(failure).toMatchObject({ reason: "accessDenied" });
    expect(source.writes()).toBe(0);
  })
);
it.effect("authorizes direct service creation with the company grant", () =>
  Effect.gen(function* () {
    const source = fixture(["company.shoppingLists.create"]);
    yield* Effect.gen(function* () {
      return yield* (yield* ShoppingLists).create(principal, {
        storeKey,
        name: { en: "Weekly" },
        items: [],
      });
    }).pipe(Effect.provide(source.layer));
    expect(source.writes()).toBe(1);
  })
);
it.effect("checks each call's acting user and selected company", () =>
  Effect.gen(function* () {
    const source = fixture(["company.shoppingLists.readOwn"]);
    yield* Effect.gen(function* () {
      const lists = yield* ShoppingLists;
      yield* lists.list(principal, { storeKey, ownership: "mine", limit: 20 });
      const another = new CustomerCommercePrincipal({
        authUserId: AuthUserId.make("second-actor"),
        customerId: CommerceCustomerId.make("second-customer"),
        businessUnitId: CommerceBusinessUnitId.make("second-company"),
        businessUnitKey: CommerceBusinessUnitKey.make("second-company-key"),
        roles: ["buyer"],
      });
      yield* lists.list(another, {
        storeKey: StoreKey.make("second-store"),
        ownership: "mine",
        limit: 20,
      });
    }).pipe(Effect.provide(source.layer));
    expect(source.checks).toEqual([
      {
        user: "actor",
        company: "company",
        permission: "company.shoppingLists.readOwn",
      },
      {
        user: "second-actor",
        company: "second-company",
        permission: "company.shoppingLists.readOwn",
      },
    ]);
  })
);
it.effect("rejects customer purchasing before checking company grants", () =>
  Effect.gen(function* () {
    const source = fixture(["company.shoppingLists.create"]);
    const failure = yield* Effect.gen(function* () {
      return yield* (yield* ShoppingLists).create(
        new B2CPurchasingPrincipal({
          authUserId: principal.authUserId,
          customerId: principal.customerId,
        }),
        { storeKey, name: { en: "Weekly" }, items: [] }
      );
    }).pipe(Effect.provide(source.layer), Effect.flip);
    expect(failure).toMatchObject({ reason: "accessDenied" });
    expect(source.checks).toHaveLength(0);
    expect(source.writes()).toBe(0);
  })
);
it.effect("rejects stale revisions before delegating a permitted write", () =>
  Effect.gen(function* () {
    const source = fixture(["company.shoppingLists.updateOthers"]);
    const failure = yield* Effect.gen(function* () {
      return yield* (yield* ShoppingLists).update(principal, {
        ...saved,
        expectedRevision: ShoppingListRevision.make("stale"),
        actions: [{ _tag: "SetName", locale: "en", value: "Changed" }],
      });
    }).pipe(Effect.provide(source.layer), Effect.flip);
    expect(failure).toMatchObject({ reason: "conflict" });
    expect(source.writes()).toBe(0);
  })
);
it.effect("does not delegate deletion when the scoped record is absent", () =>
  Effect.gen(function* () {
    const source = fixture([], Option.none());
    const failure = yield* Effect.gen(function* () {
      return yield* (yield* ShoppingLists).delete(principal, {
        ...saved,
        expectedRevision: saved.revision,
      });
    }).pipe(Effect.provide(source.layer), Effect.flip);
    expect(failure).toMatchObject({ reason: "notFound" });
    expect(source.writes()).toBe(0);
  })
);
it.effect("reports permission adapter failure without making a write", () =>
  Effect.gen(function* () {
    const layer = withShoppingListAuthorization(
      Layer.merge(
        Layer.succeed(PermissionAdapter, {
          has: () =>
            Effect.fail(
              new PermissionCheckFailure({
                reason: "unavailable",
                message: "Unavailable permissions",
              })
            ),
        }),
        Layer.succeed(ShoppingLists, {
          list: () => Effect.die("unauthorized read"),
          get: () => Effect.die("unauthorized read"),
          create: () => Effect.die("unauthorized write"),
          update: () => Effect.die("unauthorized write"),
          delete: () => Effect.die("unauthorized write"),
        })
      )
    );
    const failure = yield* Effect.gen(function* () {
      return yield* (yield* ShoppingLists).create(principal, {
        storeKey,
        name: { en: "Weekly" },
        items: [],
      });
    }).pipe(Effect.provide(layer), Effect.flip);
    expect(failure).toMatchObject({ reason: "unavailable" });
  })
);
