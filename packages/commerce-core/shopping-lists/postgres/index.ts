import { Database } from "@repo/db";
import { and, desc, eq, isNull, lt, ne, or, sql } from "@repo/db/orm";
import { Clock, DateTime, Effect, Layer, Option, Schema } from "effect";

import type { AuthenticatedCommercePrincipal } from "../../domain/commerce-request-context";
import {
  DeleteShoppingListInput,
  ListShoppingListsInput,
  ShoppingList,
  ShoppingListDraft,
  ShoppingListFailure,
  ShoppingListId,
  ShoppingListRevision,
  ShoppingListSummary,
  ShoppingListTarget,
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
          reason:
            cause instanceof Schema.SchemaError
              ? "invalidData"
              : operation === "list" || operation === "get"
                ? "unavailable"
                : "outcomeUnknown",
          message: "Shopping lists could not be stored or read.",
        });
const scope = (principal: AuthenticatedCommercePrincipal, storeKey: string) =>
  and(
    eq(lists.storeKey, storeKey),
    principal._tag === "B2CPurchasingPrincipal"
      ? and(
          isNull(lists.businessUnitId),
          eq(lists.customerId, principal.customerId)
        )
      : eq(lists.businessUnitId, principal.businessUnitId)
  );
const header = (row: typeof lists.$inferSelect) => ({
  ...row,
  ownership:
    row.businessUnitId === null
      ? { _tag: "Customer", customerId: row.customerId }
      : {
          _tag: "BusinessUnit",
          businessUnitId: row.businessUnitId,
          customerId: row.customerId ?? undefined,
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
      principal: AuthenticatedCommercePrincipal,
      input: typeof ShoppingListTarget.Type
    ) {
      const [row] = yield* db
        .select()
        .from(lists)
        .where(and(scope(principal, input.storeKey), eq(lists.id, input.id)))
        .limit(1);
      if (!row) return Option.none<ShoppingList>();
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
        principal: AuthenticatedCommercePrincipal,
        input: typeof DeleteShoppingListInput.Type,
        operation: "update" | "delete"
      ) {
        const found = yield* read(principal, input);
        if (Option.isNone(found))
          return yield* new ShoppingListFailure({
            operation,
            reason: "notFound",
            message: "The shopping list was not found.",
          });
        if (found.value.revision !== input.expectedRevision)
          return yield* new ShoppingListFailure({
            operation,
            reason: "conflict",
            message: "The shopping list changed. Reload it before saving.",
          });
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
                input.ownership === "mine"
                  ? eq(lists.customerId, principal.customerId)
                  : input.ownership === "others"
                    ? or(
                        isNull(lists.customerId),
                        ne(lists.customerId, principal.customerId)
                      )
                    : undefined,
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
              yield* db.insert(lists).values({
                ...next,
                businessUnitId:
                  next.ownership._tag === "BusinessUnit"
                    ? next.ownership.businessUnitId
                    : null,
                customerId: next.ownership.customerId ?? null,
              });
              if (next.items.length)
                yield* db
                  .insert(items)
                  .values(
                    next.items.map((item) => ({ ...item, listId: next.id }))
                  );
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
              if (!changed.length)
                return yield* new ShoppingListFailure({
                  operation: "update",
                  reason: "conflict",
                  message:
                    "The shopping list changed. Reload it before saving.",
                });
              yield* db.delete(items).where(eq(items.listId, input.id));
              if (next.items.length)
                yield* db
                  .insert(items)
                  .values(
                    next.items.map((item) => ({ ...item, listId: input.id }))
                  );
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
              if (!changed.length)
                return yield* new ShoppingListFailure({
                  operation: "delete",
                  reason: "conflict",
                  message:
                    "The shopping list changed. Reload it before deleting.",
                });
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
