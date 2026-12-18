import { expect, it } from "@effect/vitest";
import { AuthUserId } from "@repo/auth-contract/access-token";
import {
  PermissionAdapter,
  PermissionCheckFailure,
} from "@repo/auth-contract/permissions";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
} from "@repo/commerce-core/domain/commerce-account";
import {
  ShoppingListId,
  ShoppingListRevision,
} from "@repo/commerce-core/domain/shopping-list";
import type { ShoppingList } from "@repo/commerce-core/domain/shopping-list";
import { ShoppingLists } from "@repo/commerce-core/services/shopping-lists";
import { StoreKey } from "@repo/commerce-core/store";
import { Effect, Layer, Option } from "effect";

import { withShoppingListAuthorization } from "./layer";

const principal = {
  authUserId: AuthUserId.make("actor"),

  businessUnit: {
    id: CommerceBusinessUnitId.make("company"),
    key: CommerceBusinessUnitKey.make("company-key"),
  },
};
const storeKey = StoreKey.make("store");
const saved: ShoppingList = {
  createdAt: new Date(0),
  id: ShoppingListId.make("list"),
  items: [],
  name: { en: "Shared" },
  ownership: {
    _tag: "BusinessUnit",
    authUserId: AuthUserId.make("colleague"),
    businessUnitId: principal.businessUnit.id,
  },
  purpose: "shopping",
  revision: ShoppingListRevision.make("1"),
  storeKey,
  updatedAt: new Date(0),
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
              company: context.scope.id,
              permission,
              user: context.authUserId,
            });
            return allowed.includes(permission);
          }),
      }),
      Layer.succeed(ShoppingLists, {
        create: () =>
          Effect.sync(() => {
            writes += 1;
            return saved;
          }),
        delete: () =>
          Effect.sync(() => {
            writes += 1;
          }),
        get: () => Effect.succeed(record),
        list: () => Effect.succeed({ items: [] }),
        update: () =>
          Effect.sync(() => {
            writes += 1;
            return saved;
          }),
      })
    )
  );
  return { checks, layer, writes: () => writes };
};
it.effect("requires both own and other read grants for all company lists", () =>
  Effect.gen(function* () {
    const source = fixture(["company.shoppingLists.readOwn"]);
    const failure = yield* Effect.gen(function* () {
      return yield* (yield* ShoppingLists).list(principal, {
        limit: 20,
        ownership: "all",
        storeKey,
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
        actions: [{ _tag: "SetName", locale: "en", value: "Changed" }],
        expectedRevision: saved.revision,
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
        items: [],
        name: { en: "Weekly" },
        storeKey,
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
      yield* lists.list(principal, { limit: 20, ownership: "mine", storeKey });
      const another = {
        authUserId: AuthUserId.make("second-actor"),

        businessUnit: {
          id: CommerceBusinessUnitId.make("second-company"),
          key: CommerceBusinessUnitKey.make("second-company-key"),
        },
      };
      yield* lists.list(another, {
        limit: 20,
        ownership: "mine",
        storeKey: StoreKey.make("second-store"),
      });
    }).pipe(Effect.provide(source.layer));
    expect(source.checks).toEqual([
      {
        company: "company",
        permission: "company.shoppingLists.readOwn",
        user: "actor",
      },
      {
        company: "second-company",
        permission: "company.shoppingLists.readOwn",
        user: "second-actor",
      },
    ]);
  })
);
it.effect("rejects customer purchasing before checking company grants", () =>
  Effect.gen(function* () {
    const source = fixture(["company.shoppingLists.create"]);
    const failure = yield* Effect.gen(function* () {
      return yield* (yield* ShoppingLists).create(
        {
          authUserId: principal.authUserId,
        },
        { items: [], name: { en: "Weekly" }, storeKey }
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
        actions: [{ _tag: "SetName", locale: "en", value: "Changed" }],
        expectedRevision: ShoppingListRevision.make("stale"),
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
                message: "Unavailable permissions",
                reason: "unavailable",
              })
            ),
        }),
        Layer.succeed(ShoppingLists, {
          create: () => Effect.die("unauthorized write"),
          delete: () => Effect.die("unauthorized write"),
          get: () => Effect.die("unauthorized read"),
          list: () => Effect.die("unauthorized read"),
          update: () => Effect.die("unauthorized write"),
        })
      )
    );
    const failure = yield* Effect.gen(function* () {
      return yield* (yield* ShoppingLists).create(principal, {
        items: [],
        name: { en: "Weekly" },
        storeKey,
      });
    }).pipe(Effect.provide(layer), Effect.flip);
    expect(failure).toMatchObject({ reason: "unavailable" });
  })
);
