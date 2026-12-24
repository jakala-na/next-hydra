import type { AuthUserId } from "@repo/auth-contract/access-token";
import { Effect, Schema } from "effect";

import { ShoppingListFailure, ShoppingListLineItemId } from "./shopping-list";
import type {
  ShoppingListBuyer,
  ShoppingList,
  ShoppingListOwnership,
  ShoppingListTarget,
  ShoppingListAction,
} from "./shopping-list";

export const shoppingListOwnership = (
  principal: ShoppingListBuyer
): ShoppingListOwnership =>
  principal.businessUnit === undefined
    ? { _tag: "Customer", authUserId: principal.authUserId }
    : {
        _tag: "BusinessUnit",
        authUserId: principal.authUserId,
        businessUnitId: principal.businessUnit.id,
      };

export const ownsShoppingList = (
  principal: ShoppingListBuyer,
  input: Pick<ShoppingListTarget, "storeKey">,
  list: ShoppingList
) =>
  list.storeKey === input.storeKey &&
  (principal.businessUnit === undefined
    ? list.ownership._tag === "Customer" &&
      list.ownership.authUserId === principal.authUserId
    : list.ownership._tag === "BusinessUnit" &&
      list.ownership.businessUnitId === principal.businessUnit.id);

const applyAction = Effect.fn("ShoppingLists.applyAction")(function* (
  list: ShoppingList,
  action: typeof ShoppingListAction.Type,
  now: Date
) {
  switch (action._tag) {
    case "SetName": {
      return { ...list, name: { ...list.name, [action.locale]: action.value } };
    }
    case "SetDescription": {
      const { description: current, ...rest } = list;
      const translations = Object.entries({
        ...current,
        [action.locale]: action.value,
      }).flatMap(([locale, value]) =>
        value === null ? [] : [[locale, value] as const]
      );
      return translations.length > 0
        ? { ...rest, description: Object.fromEntries(translations) }
        : rest;
    }
    case "AddItem": {
      const existing = list.items.find(
        (item) => item.variantId === action.variantId
      );
      const quantity = (existing?.quantity ?? 0) + action.quantity;
      if (!Number.isSafeInteger(quantity)) {
        return yield* new ShoppingListFailure({
          message: "The requested quantity is too large.",
          operation: "update",
          reason: "invalidInput",
        });
      }
      if (existing) {
        return {
          ...list,
          items: list.items.map((item) =>
            item.id === existing.id ? { ...item, quantity } : item
          ),
        };
      }
      const id = ShoppingListLineItemId.make(
        yield* Effect.sync(crypto.randomUUID.bind(crypto))
      );
      return {
        ...list,
        items: [
          ...list.items,
          { addedAt: now, id, quantity, variantId: action.variantId },
        ],
      };
    }
    case "SetQuantity":
    case "RemoveItem": {
      if (!list.items.some((item) => item.id === action.lineItemId)) {
        return yield* new ShoppingListFailure({
          message: "The saved line no longer exists.",
          operation: "update",
          reason: "notFound",
        });
      }
      return {
        ...list,
        items:
          action._tag === "RemoveItem"
            ? list.items.filter((item) => item.id !== action.lineItemId)
            : list.items.map((item) =>
                item.id === action.lineItemId
                  ? { ...item, quantity: action.quantity }
                  : item
              ),
      };
    }
    default: {
      return action satisfies never;
    }
  }
});

export const changeShoppingList = Effect.fn("ShoppingLists.change")(function* (
  current: ShoppingList,
  actions: readonly (typeof ShoppingListAction.Type)[],
  actor: AuthUserId,
  now: Date
) {
  let list: ShoppingList = { ...current, updatedAt: now, updatedBy: actor };
  for (const action of actions) {
    list = yield* applyAction(list, action, now);
  }
  return list;
});

const Cursor = Schema.Struct({
  createdAt: Schema.DateTimeUtcFromString,
  id: Schema.NonEmptyString,
});
export const shoppingListCursor = (list: {
  readonly id: string;
  readonly createdAt: Date;
}) => JSON.stringify({ createdAt: list.createdAt.toISOString(), id: list.id });
export const readShoppingListCursor = (cursor: string | undefined) =>
  cursor === undefined
    ? Effect.void
    : Schema.decodeEffect(Schema.fromJsonString(Cursor))(cursor).pipe(
        Effect.mapError(
          (cause) =>
            new ShoppingListFailure({
              cause,
              message: "The shopping list cursor is invalid.",
              operation: "list",
              reason: "invalidInput",
            })
        )
      );
