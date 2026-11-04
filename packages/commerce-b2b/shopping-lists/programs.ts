import { Permissions } from "@repo/auth-contract/permissions";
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
import { Effect, Option } from "effect";

import { companyPermissionContext } from "../permissions";
import { shoppingListAuthorization } from "./permissions";

const buyer = (operation: ShoppingListFailure["operation"]) =>
  Effect.gen(function* () {
    const { principal } = yield* CommerceContext;
    if (principal._tag !== "CustomerCommercePrincipal")
      return yield* new ShoppingListFailure({
        operation,
        reason: "accessDenied",
        message: "Select a company to use its shopping lists.",
      });
    return principal;
  });
const authorize = (
  permission: Parameters<typeof shoppingListAuthorization.has>[0],
  operation: ShoppingListFailure["operation"]
) =>
  Effect.gen(function* () {
    const principal = yield* buyer(operation);
    const allowed = yield* shoppingListAuthorization
      .has(permission)
      .pipe(
        Effect.provide(Permissions.layer(companyPermissionContext(principal)))
      );
    if (!allowed)
      return yield* new ShoppingListFailure({
        operation,
        reason: "accessDenied",
        message: "This shopping list action has not been granted.",
      });
    return principal;
  });
const accessible = (
  input: ShoppingListTarget,
  operation: "get" | "update" | "delete"
) =>
  Effect.gen(function* () {
    const principal = yield* buyer(operation);
    const lists = yield* ShoppingLists;
    const found = yield* lists.get(principal, input);
    if (Option.isSome(found)) {
      const own = found.value.ownership.customerId === principal.customerId;
      const action = operation === "get" ? "read" : operation;
      yield* authorize(
        `company.shoppingLists.${action}${own ? "Own" : "Others"}`,
        operation
      );
    }
    return { principal, lists, found };
  });
export const listShoppingLists = Effect.fn("CompanyShoppingLists.list")(
  function* (input: ListShoppingListsInput) {
    const principal = yield* buyer("list");
    if (input.ownership !== "others")
      yield* authorize("company.shoppingLists.readOwn", "list");
    if (input.ownership !== "mine")
      yield* authorize("company.shoppingLists.readOthers", "list");
    return yield* (yield* ShoppingLists).list(principal, input);
  }
);
export const getShoppingList = Effect.fn("CompanyShoppingLists.get")(function* (
  input: ShoppingListTarget
) {
  return (yield* accessible(input, "get")).found;
});
export const createShoppingList = Effect.fn("CompanyShoppingLists.create")(
  function* (input: typeof ShoppingListDraft.Type) {
    const principal = yield* authorize(
      "company.shoppingLists.create",
      "create"
    );
    return yield* (yield* ShoppingLists).create(principal, input);
  }
);
export const updateShoppingList = Effect.fn("CompanyShoppingLists.update")(
  function* (input: UpdateShoppingListInput) {
    const { principal, lists, found } = yield* accessible(input, "update");
    if (Option.isNone(found))
      return yield* new ShoppingListFailure({
        operation: "update",
        reason: "notFound",
        message: "The shopping list was not found.",
      });
    if (found.value.revision !== input.expectedRevision)
      return yield* new ShoppingListFailure({
        operation: "update",
        reason: "conflict",
        message: "The shopping list changed. Reload it before saving.",
      });
    return yield* lists.update(principal, input);
  }
);
export const deleteShoppingList = Effect.fn("CompanyShoppingLists.delete")(
  function* (input: DeleteShoppingListInput) {
    const { principal, lists, found } = yield* accessible(input, "delete");
    if (Option.isNone(found))
      return yield* new ShoppingListFailure({
        operation: "delete",
        reason: "notFound",
        message: "The shopping list was not found.",
      });
    if (found.value.revision !== input.expectedRevision)
      return yield* new ShoppingListFailure({
        operation: "delete",
        reason: "conflict",
        message: "The shopping list changed. Reload it before deleting.",
      });
    return yield* lists.delete(principal, input);
  }
);
