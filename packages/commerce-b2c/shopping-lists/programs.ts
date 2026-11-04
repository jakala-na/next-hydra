import { ShoppingListFailure } from "@repo/commerce-core/domain/shopping-list";
import type {
  DeleteShoppingListInput,
  ListShoppingListsInput,
  ShoppingListDraft,
  ShoppingListTarget,
  UpdateShoppingListInput,
} from "@repo/commerce-core/domain/shopping-list";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { ShoppingLists } from "@repo/commerce-core/services/shopping-lists";
import { Effect } from "effect";

const customer = (operation: ShoppingListFailure["operation"]) =>
  Effect.gen(function* () {
    const { principal } = yield* CommerceContext;
    if (principal._tag !== "B2CPurchasingPrincipal")
      return yield* new ShoppingListFailure({
        operation,
        reason: "accessDenied",
        message: "Sign in as a customer to use customer shopping lists.",
      });
    return principal;
  });
export const listShoppingLists = Effect.fn("CustomerShoppingLists.list")(
  function* (input: ListShoppingListsInput) {
    return yield* (yield* ShoppingLists).list(yield* customer("list"), input);
  }
);
export const getShoppingList = Effect.fn("CustomerShoppingLists.get")(
  function* (input: ShoppingListTarget) {
    return yield* (yield* ShoppingLists).get(yield* customer("get"), input);
  }
);
export const createShoppingList = Effect.fn("CustomerShoppingLists.create")(
  function* (input: typeof ShoppingListDraft.Type) {
    return yield* (yield* ShoppingLists).create(
      yield* customer("create"),
      input
    );
  }
);
export const updateShoppingList = Effect.fn("CustomerShoppingLists.update")(
  function* (input: UpdateShoppingListInput) {
    return yield* (yield* ShoppingLists).update(
      yield* customer("update"),
      input
    );
  }
);
export const deleteShoppingList = Effect.fn("CustomerShoppingLists.delete")(
  function* (input: DeleteShoppingListInput) {
    return yield* (yield* ShoppingLists).delete(
      yield* customer("delete"),
      input
    );
  }
);
