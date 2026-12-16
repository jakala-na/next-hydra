import { Database } from "@repo/db";
import { and, desc, eq, isNull, lt, ne, or, sql } from "@repo/db/orm";
import { Clock, DateTime, Effect, Layer, Option, Schema } from "effect";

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
    cause instanceof ShoppingListFailure
      ? new ShoppingListFailure({
          cause: cause.cause,
          message: cause.message,
          reason: cause.reason,
          operation,
        })
      : new ShoppingListFailure({
          cause,
          operation,
          reason: failureReason(operation, cause),
          message: "Shopping lists could not be stored or read.",
        });
const ownership = (
  principal: ShoppingListBuyer,
  filter: (typeof ListShoppingListsInput.Type)["ownership"]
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
  ownership:
    row.businessUnitId === null
      ? { _tag: "Customer", authUserId: row.authUserId }
      : {
          _tag: "BusinessUnit",
          businessUnitId: row.businessUnitId,
          authUserId: row.authUserId ?? undefined,
        },
  description: row.description ?? undefined,
  createdBy: row.createdBy ?? undefined,
  updatedBy: row.updatedBy ?? undefined,
});

export const shoppingListsPostgresLayer = Layer.effect(
  ShoppingLists,
  Effect.gen(function* () {
    const db = yield* Database;
    const read = Effect.fn("PostgresShoppingLists.read")(function* (
      principal: ShoppingListBuyer,
      input: typeof ShoppingListReadInput.Type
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
        input: typeof DeleteShoppingListInput.Type,
        operation: "update" | "delete"
      ) {
        const found = yield* read(principal, input);
        if (Option.isNone(found)) {
          return yield* new ShoppingListFailure({
            operation,
            reason: "notFound",
            message: "The shopping list was not found.",
          });
        }
        if (found.value.revision !== input.expectedRevision) {
          return yield* new ShoppingListFailure({
            operation,
            reason: "conflict",
            message: "The shopping list changed. Reload it before saving.",
          });
        }
        return found.value;
      }
    );
    return ShoppingLists.of({
      list: Effect.fn("PostgresShoppingLists.list")(
        function* (principal, raw) {
          const input = yield* Schema.decodeUnknownEffect(
            ListShoppingListsInput
          )(raw).pipe(
            Effect.mapError(
              (cause) =>
                new ShoppingListFailure({
                  cause,
                  operation: "list",
                  reason: "invalidInput",
                  message: "Invalid shopping list query.",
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
      get: Effect.fn("PostgresShoppingLists.get")((principal, input) =>
        db
          .transaction(() => read(principal, input), {
            isolationLevel: "repeatable read",
          })
          .pipe(Effect.mapError(failure("get")))
      ),
      create: Effect.fn("PostgresShoppingLists.create")(
        function* (principal, raw) {
          const draft = yield* Schema.decodeUnknownEffect(ShoppingListDraft)(
            raw
          ).pipe(
            Effect.mapError(
              (cause) =>
                new ShoppingListFailure({
                  cause,
                  operation: "create",
                  reason: "invalidInput",
                  message: "Invalid shopping list.",
                })
            )
          );
          const now = new Date(yield* Clock.currentTimeMillis);
          const initial: ShoppingList = {
            ...draft,
            purpose: draft.purpose ?? "shopping",
            id: ShoppingListId.make(
              yield* Effect.sync(() => crypto.randomUUID())
            ),
            revision: ShoppingListRevision.make(
              yield* Effect.sync(() => crypto.randomUUID())
            ),
            ownership: shoppingListOwnership(principal),
            createdAt: now,
            updatedAt: now,
            createdBy: principal.authUserId,
            updatedBy: principal.authUserId,
            items: [],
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
                  businessUnitId:
                    next.ownership._tag === "BusinessUnit"
                      ? next.ownership.businessUnitId
                      : null,
                  authUserId: next.ownership.authUserId ?? null,
                })
                .onConflictDoNothing()
                .returning({ id: lists.id });
              if (inserted.length === 0) {
                return yield* new ShoppingListFailure({
                  operation: "create",
                  reason: "conflict",
                  message: "A list already exists for this purpose and owner.",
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
      update: Effect.fn("PostgresShoppingLists.update")(
        function* (principal, raw) {
          const input = yield* Schema.decodeUnknownEffect(
            UpdateShoppingListInput
          )(raw).pipe(
            Effect.mapError(
              (cause) =>
                new ShoppingListFailure({
                  cause,
                  operation: "update",
                  reason: "invalidInput",
                  message: "Invalid shopping list update.",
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
                new Date(yield* Clock.currentTimeMillis)
              );
              const revision = ShoppingListRevision.make(
                yield* Effect.sync(() => crypto.randomUUID())
              );
              const changed = yield* db
                .update(lists)
                .set({
                  name: next.name,
                  description: next.description ?? null,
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
                  operation: "update",
                  reason: "conflict",
                  message:
                    "The shopping list changed. Reload it before saving.",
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
      delete: Effect.fn("PostgresShoppingLists.delete")(
        function* (principal, raw) {
          const input = yield* Schema.decodeUnknownEffect(
            DeleteShoppingListInput
          )(raw).pipe(
            Effect.mapError(
              (cause) =>
                new ShoppingListFailure({
                  cause,
                  operation: "delete",
                  reason: "invalidInput",
                  message: "Invalid shopping list deletion.",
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
                  operation: "delete",
                  reason: "conflict",
                  message:
                    "The shopping list changed. Reload it before deleting.",
                });
              }
            })
          );
        },
        Effect.mapError(failure("delete"))
      ),
    });
  })
);

export const shoppingListsLayer = shoppingListsPostgresLayer.pipe(
  Layer.provide(Database.layer)
);
