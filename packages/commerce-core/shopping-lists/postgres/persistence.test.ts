import path from "node:path";

import { AuthUserId } from "@repo/auth-contract/access-token";
import { Database } from "@repo/db";
import { migrateDatabase } from "@repo/db/migrations";
import { sql } from "@repo/db/orm";
import { Effect, Exit, Layer, ManagedRuntime, Option, Redacted } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
} from "../../domain/commerce-account";
import { ShoppingListLineItemId } from "../../domain/shopping-list";
import { VariantId } from "../../product/identity";
import { ShoppingLists } from "../../services/shopping-lists";
import { StoreKey } from "../../store";
import { setFavorite } from "../favorites";
import { shoppingListsPostgresLayer } from "./index";

const url = process.env.TEST_DATABASE_URL;
const schema = `shopping_test_${crypto.randomUUID().replaceAll("-", "")}`;
const runtime = ManagedRuntime.make(
  shoppingListsPostgresLayer.pipe(
    Layer.provideMerge(
      Database.layerWithConfig({
        url: Redacted.make(url ?? "postgres://unused"),
        startupParameters: { search_path: schema },
        maxConnections: 5,
      })
    )
  )
);
const buyer = {
  authUserId: AuthUserId.make("buyer"),
};
const other = {
  authUserId: AuthUserId.make("other"),
};
const companyBuyer = (customer = "customer", company = "company") => ({
  authUserId: AuthUserId.make(customer),

  businessUnit: {
    id: CommerceBusinessUnitId.make(company),
    key: CommerceBusinessUnitKey.make(company),
  },
});
const storeKey = StoreKey.make("shop");
const variantId = VariantId.make("opaque-variant");
const draft = {
  storeKey,
  name: { en: "Weekly", fr: "Hebdomadaire" },
  items: [{ variantId, quantity: 2 }],
};

(url ? describe : describe.skip)("Postgres ShoppingLists capability", () => {
  beforeAll(async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const db = yield* Database;
        yield* db.execute(sql.raw(`CREATE SCHEMA "${schema}"`));
        yield* migrateDatabase({
          migrationsFolder: path.join(import.meta.dirname, "migrations"),
          migrationsSchema: schema,
        });
      })
    );
  });

  afterAll(async () => {
    try {
      await runtime.runPromise(
        Effect.gen(function* () {
          const db = yield* Database;
          yield* db.execute(sql.raw(`DROP SCHEMA "${schema}" CASCADE`));
        })
      );
    } finally {
      await runtime.dispose();
    }
  });

  it("keeps one Favorites list during concurrent saves and makes saving a variant idempotent", async () => {
    const principal = {
      authUserId: AuthUserId.make("favorites-buyer"),
    };
    const save = (variantId: string, saved = true) =>
      setFavorite(principal, {
        storeKey,
        name: { en: "Wish List" },
        variantId: VariantId.make(variantId),
        saved,
      });
    const rows = await Promise.all(
      ["blue-medium", "green-large"].map(
        async (variant) => await runtime.runPromise(save(variant))
      )
    );
    expect(new Set(rows.map((row) => Option.getOrThrow(row).id)).size).toBe(1);
    await runtime.runPromise(save("blue-medium"));
    const current = await runtime.runPromise(
      ShoppingLists.pipe(
        Effect.flatMap((lists) =>
          lists.get(principal, { storeKey, purpose: "favorites" })
        )
      )
    );
    expect(
      Object.fromEntries(
        Option.getOrThrow(current).items.map((item) => [
          item.variantId,
          item.quantity,
        ])
      )
    ).toEqual({ "blue-medium": 1, "green-large": 1 });
    await runtime.runPromise(save("blue-medium", false));
    const remaining = await runtime.runPromise(
      ShoppingLists.pipe(
        Effect.flatMap((lists) =>
          lists.get(principal, { storeKey, purpose: "favorites" })
        )
      )
    );
    expect(
      Option.getOrThrow(remaining).items.map((item) => item.variantId)
    ).toEqual(["green-large"]);
    const hidden = await runtime.runPromise(
      ShoppingLists.pipe(
        Effect.flatMap((lists) =>
          lists.get(other, { storeKey, purpose: "favorites" })
        )
      )
    );
    expect(Option.isNone(hidden)).toBeTruthy();
  });

  it("separates Favorites by Store and the selected company for the same buyer", async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const principal = companyBuyer(
          "favorites-associate",
          "favorites-company-a"
        );
        const created = yield* setFavorite(principal, {
          storeKey,
          name: { en: "Wish List" },
          variantId,
          saved: true,
        });
        expect(Option.isSome(created)).toBeTruthy();
        const lists = yield* ShoppingLists;
        expect(
          yield* lists.get(
            companyBuyer("favorites-associate", "favorites-company-b"),
            { storeKey, purpose: "favorites" }
          )
        ).toEqual(Option.none());
        expect(
          yield* lists.get(principal, {
            storeKey: StoreKey.make("other-store"),
            purpose: "favorites",
          })
        ).toEqual(Option.none());
      })
    );
  });

  it("creates a customer list and hides it from other buyers, companies and Stores", async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const lists = yield* ShoppingLists;
        const created = yield* lists.create(buyer, draft);
        expect(created.items[0]?.quantity).toBe(2);
        expect(Option.isSome(yield* lists.get(buyer, created))).toBeTruthy();
        expect(yield* lists.get(other, created)).toEqual(Option.none());
        expect(yield* lists.get(companyBuyer(), created)).toEqual(
          Option.none()
        );
        expect(
          yield* lists.get(buyer, {
            ...created,
            storeKey: StoreKey.make("other-store"),
          })
        ).toEqual(Option.none());
      })
    );
  });

  it("increments matching variants, keeps line identity and preserves other translations", async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const lists = yield* ShoppingLists;
        const created = yield* lists.create(buyer, draft);
        const updated = yield* lists.update(buyer, {
          ...created,
          expectedRevision: created.revision,
          actions: [
            { _tag: "AddItem", variantId, quantity: 3 },
            { _tag: "SetName", locale: "en", value: "Replenishment" },
            { _tag: "SetDescription", locale: "fr", value: "Chaque semaine" },
          ],
        });
        expect(updated.items).toEqual([{ ...created.items[0], quantity: 5 }]);
        expect(updated.name).toEqual({
          en: "Replenishment",
          fr: "Hebdomadaire",
        });
        expect(updated.description).toEqual({ fr: "Chaque semaine" });
        expect(updated.revision).not.toBe(created.revision);
        const [line] = updated.items;
        if (!line) {
          throw new Error("Expected saved line");
        }
        const changed = yield* lists.update(buyer, {
          ...updated,
          expectedRevision: updated.revision,
          actions: [{ _tag: "SetQuantity", lineItemId: line.id, quantity: 7 }],
        });
        expect(changed.items[0]?.quantity).toBe(7);
      })
    );
  });

  it("rejects stale updates and rolls back a rejected action batch", async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const lists = yield* ShoppingLists;
        const created = yield* lists.create(buyer, draft);
        const updated = yield* lists.update(buyer, {
          ...created,
          expectedRevision: created.revision,
          actions: [{ _tag: "AddItem", variantId, quantity: 1 }],
        });
        const stale = yield* Effect.result(
          lists.update(buyer, {
            ...created,
            expectedRevision: created.revision,
            actions: [{ _tag: "SetName", locale: "en", value: "Stale" }],
          })
        );
        expect(stale._tag).toBe("Failure");
        if (stale._tag === "Failure") {
          expect(stale.failure.reason).toBe("conflict");
        }
        const rejected = yield* Effect.result(
          lists.update(buyer, {
            ...updated,
            expectedRevision: updated.revision,
            actions: [
              { _tag: "SetName", locale: "en", value: "Must roll back" },
              {
                _tag: "RemoveItem",
                lineItemId: ShoppingListLineItemId.make("missing"),
              },
            ],
          })
        );
        expect(rejected._tag).toBe("Failure");
        expect(
          Option.getOrThrow(yield* lists.get(buyer, created)).name
        ).toEqual(draft.name);
      })
    );
  });

  it("shares company lists within the selected Business Unit and separates own/other lists", async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const lists = yield* ShoppingLists;
        const created = yield* lists.create(companyBuyer(), draft);
        const colleague = companyBuyer("colleague");
        expect(
          Option.isSome(yield* lists.get(colleague, created))
        ).toBeTruthy();
        expect(
          yield* lists.get(
            companyBuyer("colleague", "different-company"),
            created
          )
        ).toEqual(Option.none());
        expect(
          (yield* lists.list(colleague, {
            storeKey,
            ownership: "mine",
            limit: 10,
          })).items
        ).toHaveLength(0);
        expect(
          (yield* lists.list(colleague, {
            storeKey,
            ownership: "others",
            limit: 10,
          })).items.map((item) => item.id)
        ).toContain(created.id);
      })
    );
  });

  it("allows only one concurrent writer for the same revision", async () => {
    const created = await runtime.runPromise(
      Effect.gen(function* () {
        return yield* (yield* ShoppingLists).create(buyer, draft);
      })
    );
    const results = await Promise.all(
      ["First", "Second"].map(
        async (value) =>
          await runtime.runPromiseExit(
            Effect.gen(function* () {
              return yield* (yield* ShoppingLists).update(buyer, {
                ...created,
                expectedRevision: created.revision,
                actions: [{ _tag: "SetName", locale: "en", value }],
              });
            })
          )
      )
    );
    expect(results.filter(Exit.isSuccess)).toHaveLength(1);
    expect(results.filter(Exit.isFailure)).toHaveLength(1);
  });

  it("paginates scoped summaries and deletes using the expected revision", async () => {
    await runtime.runPromise(
      Effect.gen(function* () {
        const lists = yield* ShoppingLists;
        const principal = companyBuyer("pagination", "pagination-company");
        for (let index = 0; index < 3; index += 1) {
          yield* lists.create(principal, draft);
        }
        const first = yield* lists.list(principal, {
          storeKey,
          ownership: "all",
          limit: 2,
        });
        const second = yield* lists.list(principal, {
          storeKey,
          ownership: "all",
          limit: 2,
          cursor: first.nextCursor,
        });
        expect(first.items).toHaveLength(2);
        expect(second.items).toHaveLength(1);
        expect(
          new Set([...first.items, ...second.items].map((item) => item.id)).size
        ).toBe(3);
        const [entry] = first.items;
        if (!entry) {
          throw new Error("Expected saved list");
        }
        yield* lists.delete(principal, {
          ...entry,
          expectedRevision: entry.revision,
        });
        expect(yield* lists.get(principal, entry)).toEqual(Option.none());
      })
    );
  });
});
