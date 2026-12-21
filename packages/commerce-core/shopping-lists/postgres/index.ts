import { randomUUID } from "node:crypto";

import { Database } from "@repo/db";
import { and, desc, eq, isNull, lt, ne, or, sql } from "@repo/db/orm";
import { DateTime, Effect, Layer, Option, Schema } from "effect";

import type {
  ShoppingListBuyer,
  ShoppingListReadInput,
} from "../../domain/shopping-list";
import {
  DeleteShoppingListInput,
  ListShoppingListsInput,
  ShoppingList,
  ShoppingListDraft,
  ShoppingListFailure,
  ShoppingListId,
  ShoppingListRevision,
  ShoppingListSummary,
  UpdateShoppingListInput,
} from "../../domain/shopping-list";
import {
  changeShoppingList,
  readShoppingListCursor,
  shoppingListCursor,
  shoppingListOwnership,
} from "../../domain/shopping-list-operations";
import { ShoppingLists } from "../../services/shopping-lists";
import { shoppingListItems as items, shoppingLists as lists } from "./schema";

const failureReason = (
  operation: ShoppingListFailure["operation"],
  cause: unknown
): ShoppingListFailure["reason"] => {
  if (cause instanceof Schema.SchemaError) {
    return "invalidData";
  }
  return operation === "list" || operation === "get"
    ? "unavailable"
    : "outcomeUnknown";
};

const failure =
  (operation: ShoppingListFailure["operation"]) => (cause: unknown) =>
    Schema.is(ShoppingListFailure)(cause)
      ? new ShoppingListFailure({
          cause: cause.cause,
          message: cause.message,
          operation,
          reason: cause.reason,
        })
      : new ShoppingListFailure({
          cause,
          message: "Shopping lists could not be stored or read.",
          operation,
          reason: failureReason(operation, cause),
        });
const ownership = (
  principal: ShoppingListBuyer,
  filter: ListShoppingListsInput["ownership"]
) => {
  switch (filter) {
    case "mine": {
      return eq(lists.authUserId, principal.authUserId);
    }
    case "others": {
      return or(
        isNull(lists.authUserId),
        ne(lists.authUserId, principal.authUserId)
      );
    }
    case "all": {
      return undefined;
    }
    default: {
      return filter satisfies never;
    }
  }
};
const scope = (principal: ShoppingListBuyer, storeKey: string) =>
  and(
    eq(lists.storeKey, storeKey),
    principal.businessUnit === undefined
      ? and(
          isNull(lists.businessUnitId),
          eq(lists.authUserId, principal.authUserId)
        )
      : eq(lists.businessUnitId, principal.businessUnit.id)
  );
const header = (row: typeof lists.$inferSelect) => ({
  ...row,
  createdBy: row.createdBy ?? undefined,
  description: row.description ?? undefined,
  ownership:
    row.businessUnitId === null
      ? { _tag: "Customer", authUserId: row.authUserId }
      : {
          _tag: "BusinessUnit",
          authUserId: row.authUserId ?? undefined,
          businessUnitId: row.businessUnitId,
        },
  updatedBy: row.updatedBy ?? undefined,
});

export const shoppingListsPostgresLayer = Layer.effect(
  ShoppingLists,
  Effect.gen(function* () {
    const db = yield* Database;
    const read = Effect.fn("PostgresShoppingLists.read")(function* (
      principal: ShoppingListBuyer,
      input: ShoppingListReadInput
    ) {
      const [row] = yield* db
        .select()
        .from(lists)
        .where(
          and(
            scope(principal, input.storeKey),
            "id" in input
              ? eq(lists.id, input.id)
              : and(
                  eq(lists.purpose, "favorites"),
                  eq(lists.authUserId, principal.authUserId)
                )
          )
        )
        .limit(1);
      if (!row) {
        return Option.none<ShoppingList>();
      }
      const lines = yield* db
        .select()
        .from(items)
        .where(eq(items.listId, row.id))
        .orderBy(items.addedAt, items.id);
      return Option.some(
        yield* Schema.decodeUnknownEffect(ShoppingList)({
          ...header(row),
          items: lines,
        })
      );
    });
    const requireCurrent = Effect.fn("PostgresShoppingLists.requireCurrent")(
      function* (
        principal: ShoppingListBuyer,
        input: DeleteShoppingListInput,
        operation: "update" | "delete"
      ) {
        const found = yield* read(principal, input);
        if (Option.isNone(found)) {
          return yield* new ShoppingListFailure({
            message: "The shopping list was not found.",
            operation,
            reason: "notFound",
          });
        }
        if (found.value.revision !== input.expectedRevision) {
          return yield* new ShoppingListFailure({
            message: "The shopping list changed. Reload it before saving.",
            operation,
            reason: "conflict",
          });
        }
        return found.value;
      }
    );
    return ShoppingLists.of({
      create: Effect.fn("PostgresShoppingLists.create")(
        function* (principal, raw) {
          const draft = yield* Schema.decodeEffect(ShoppingListDraft)(raw).pipe(
            Effect.mapError(
              (cause) =>
                new ShoppingListFailure({
                  cause,
                  message: "Invalid shopping list.",
                  operation: "create",
                  reason: "invalidInput",
                })
            )
          );
          const now = yield* DateTime.nowAsDate;
          const initial: ShoppingList = {
            ...draft,
            createdAt: now,
            createdBy: principal.authUserId,
            id: ShoppingListId.make(yield* Effect.sync(randomUUID)),
            items: [],
            ownership: shoppingListOwnership(principal),
            purpose: draft.purpose ?? "shopping",
            revision: ShoppingListRevision.make(yield* Effect.sync(randomUUID)),
            updatedAt: now,
            updatedBy: principal.authUserId,
          };
          const next = yield* changeShoppingList(
            initial,
            draft.items.map((item) => ({ _tag: "AddItem", ...item })),
            principal.authUserId,
            now
          );
          return yield* db.transaction(() =>
            Effect.gen(function* () {
              const inserted = yield* db
                .insert(lists)
                .values({
                  ...next,
                  authUserId: next.ownership.authUserId ?? null,
                  businessUnitId:
                    next.ownership._tag === "BusinessUnit"
                      ? next.ownership.businessUnitId
                      : null,
                })
                .onConflictDoNothing()
                .returning({ id: lists.id });
              if (inserted.length === 0) {
                return yield* new ShoppingListFailure({
                  message: "A list already exists for this purpose and owner.",
                  operation: "create",
                  reason: "conflict",
                });
              }
              if (next.items.length) {
                yield* db
                  .insert(items)
                  .values(
                    next.items.map((item) => ({ ...item, listId: next.id }))
                  );
              }
              return next;
            })
          );
        },
        Effect.mapError(failure("create"))
      ),
      delete: Effect.fn("PostgresShoppingLists.delete")(
        function* (principal, raw) {
          const input = yield* Schema.decodeEffect(DeleteShoppingListInput)(
            raw
          ).pipe(
            Effect.mapError(
              (cause) =>
                new ShoppingListFailure({
                  cause,
                  message: "Invalid shopping list deletion.",
                  operation: "delete",
                  reason: "invalidInput",
                })
            )
          );
          yield* db.transaction(() =>
            Effect.gen(function* () {
              yield* requireCurrent(principal, input, "delete");
              const changed = yield* db
                .delete(lists)
                .where(
                  and(
                    scope(principal, input.storeKey),
                    eq(lists.id, input.id),
                    eq(lists.revision, input.expectedRevision)
                  )
                )
                .returning({ id: lists.id });
              if (!changed.length) {
                return yield* new ShoppingListFailure({
                  message:
                    "The shopping list changed. Reload it before deleting.",
                  operation: "delete",
                  reason: "conflict",
                });
              }
            })
          );
        },
        Effect.mapError(failure("delete"))
      ),
      get: Effect.fn("PostgresShoppingLists.get")((principal, input) =>
        db
          .transaction(() => read(principal, input), {
            isolationLevel: "repeatable read",
          })
          .pipe(Effect.mapError(failure("get")))
      ),
      list: Effect.fn("PostgresShoppingLists.list")(
        function* (principal, raw) {
          const input = yield* Schema.decodeEffect(ListShoppingListsInput)(
            raw
          ).pipe(
            Effect.mapError(
              (cause) =>
                new ShoppingListFailure({
                  cause,
                  message: "Invalid shopping list query.",
                  operation: "list",
                  reason: "invalidInput",
                })
            )
          );
          const cursor = yield* readShoppingListCursor(input.cursor);
          const rows = yield* db
            .select({
              header: lists,
              itemCount: sql<number>`(select count(*)::int from ${items} where ${items.listId} = ${lists.id})`,
            })
            .from(lists)
            .where(
              and(
                scope(principal, input.storeKey),
                ownership(principal, input.ownership),
                cursor
                  ? or(
                      lt(lists.createdAt, DateTime.toDateUtc(cursor.createdAt)),
                      and(
                        eq(
                          lists.createdAt,
                          DateTime.toDateUtc(cursor.createdAt)
                        ),
                        lt(lists.id, cursor.id)
                      )
                    )
                  : undefined
              )
            )
            .orderBy(desc(lists.createdAt), desc(lists.id))
            .limit(input.limit + 1)
            .pipe(Effect.mapError(failure("list")));
          const summaries = yield* Effect.forEach(
            rows.slice(0, input.limit),
            (row) =>
              Schema.decodeUnknownEffect(ShoppingListSummary)({
                ...header(row.header),
                itemCount: row.itemCount,
              })
          );
          const last = summaries.at(-1);
          return {
            items: summaries,
            ...(rows.length > input.limit && last
              ? { nextCursor: shoppingListCursor(last) }
              : {}),
          };
        },
        Effect.mapError(failure("list"))
      ),
      update: Effect.fn("PostgresShoppingLists.update")(
        function* (principal, raw) {
          const input = yield* Schema.decodeEffect(UpdateShoppingListInput)(
            raw
          ).pipe(
            Effect.mapError(
              (cause) =>
                new ShoppingListFailure({
                  cause,
                  message: "Invalid shopping list update.",
                  operation: "update",
                  reason: "invalidInput",
                })
            )
          );
          return yield* db.transaction(() =>
            Effect.gen(function* () {
              const current = yield* requireCurrent(principal, input, "update");
              const next = yield* changeShoppingList(
                current,
                input.actions,
                principal.authUserId,
                yield* DateTime.nowAsDate
              );
              const revision = ShoppingListRevision.make(
                yield* Effect.sync(randomUUID)
              );
              const changed = yield* db
                .update(lists)
                .set({
                  description: next.description ?? null,
                  name: next.name,
                  revision,
                  updatedAt: next.updatedAt,
                  updatedBy: principal.authUserId,
                })
                .where(
                  and(
                    scope(principal, input.storeKey),
                    eq(lists.id, input.id),
                    eq(lists.revision, input.expectedRevision)
                  )
                )
                .returning({ id: lists.id });
              if (!changed.length) {
                return yield* new ShoppingListFailure({
                  message:
                    "The shopping list changed. Reload it before saving.",
                  operation: "update",
                  reason: "conflict",
                });
              }
              yield* db.delete(items).where(eq(items.listId, input.id));
              if (next.items.length) {
                yield* db
                  .insert(items)
                  .values(
                    next.items.map((item) => ({ ...item, listId: input.id }))
                  );
              }
              return { ...next, revision };
            })
          );
        },
        Effect.mapError(failure("update"))
      ),
    });
  })
);

export const shoppingListsLayer = shoppingListsPostgresLayer.pipe(
  Layer.provide(Database.layer)
);
