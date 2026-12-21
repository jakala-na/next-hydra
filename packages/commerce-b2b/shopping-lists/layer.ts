import {
  PermissionAdapter,
  Permissions,
} from "@repo/auth-contract/permissions";
import { ShoppingListFailure } from "@repo/commerce-core/domain/shopping-list";
import type {
  ShoppingListBuyer,
  ShoppingListReadInput,
} from "@repo/commerce-core/domain/shopping-list";
import { ShoppingLists } from "@repo/commerce-core/services/shopping-lists";
import { Effect, Layer, Option } from "effect";

import { companyPermissionContext } from "../permissions";
import { shoppingListAuthorization } from "./permissions";

type CompanyBuyer = ShoppingListBuyer & {
  readonly businessUnit: NonNullable<ShoppingListBuyer["businessUnit"]>;
};

const buyer = (
  principal: ShoppingListBuyer,
  operation: ShoppingListFailure["operation"]
) =>
  principal.businessUnit === undefined
    ? Effect.fail(
        new ShoppingListFailure({
          message: "Company shopping lists require a selected Business Unit.",
          operation,
          reason: "accessDenied",
        })
      )
    : Effect.succeed({ ...principal, businessUnit: principal.businessUnit });

/** Captures dependencies, never a selected buyer, company or Store. */
export const shoppingListsAuthorizationLayer = Layer.effect(
  ShoppingLists,
  Effect.gen(function* () {
    const lists = yield* ShoppingLists;
    const adapter = yield* PermissionAdapter;
    const authorize = (
      principal: CompanyBuyer,
      permission: Parameters<typeof shoppingListAuthorization.has>[0],
      operation: ShoppingListFailure["operation"]
    ) =>
      Effect.gen(function* () {
        const allowed = yield* shoppingListAuthorization.has(permission).pipe(
          Effect.provide(
            Permissions.layerWith(
              companyPermissionContext({
                authUserId: principal.authUserId,
                businessUnitId: principal.businessUnit.id,
              }),
              adapter
            )
          ),
          Effect.mapError(
            (cause) =>
              new ShoppingListFailure({
                cause,
                message: "Shopping list permissions could not be checked.",
                operation,
                reason:
                  cause.reason === "unavailable"
                    ? "unavailable"
                    : "invalidData",
              })
          )
        );
        if (!allowed) {
          return yield* new ShoppingListFailure({
            message: "This shopping list action has not been granted.",
            operation,
            reason: "accessDenied",
          });
        }
      });
    const accessible = (
      principal: ShoppingListBuyer,
      input: ShoppingListReadInput,
      operation: "get" | "update" | "delete"
    ) =>
      Effect.gen(function* () {
        const actor = yield* buyer(principal, operation);
        const found = yield* lists.get(actor, input).pipe(
          Effect.mapError(
            (cause) =>
              new ShoppingListFailure({
                cause,
                message: cause.message,
                operation,
                reason: cause.reason,
              })
          )
        );
        if (Option.isSome(found)) {
          const own = found.value.ownership.authUserId === actor.authUserId;
          const action = operation === "get" ? "read" : operation;
          yield* authorize(
            actor,
            `company.shoppingLists.${action}${own ? "Own" : "Others"}`,
            operation
          );
        }
        return { actor, found };
      });
    return ShoppingLists.of({
      create: Effect.fn("CompanyShoppingLists.create")(
        function* (principal, input) {
          const actor = yield* buyer(principal, "create");
          yield* authorize(actor, "company.shoppingLists.create", "create");
          return yield* lists.create(actor, input);
        }
      ),
      delete: Effect.fn("CompanyShoppingLists.delete")(
        function* (principal, input) {
          const { actor, found } = yield* accessible(
            principal,
            input,
            "delete"
          );
          if (Option.isNone(found)) {
            return yield* new ShoppingListFailure({
              message: "The shopping list was not found.",
              operation: "delete",
              reason: "notFound",
            });
          }
          if (found.value.revision !== input.expectedRevision) {
            return yield* new ShoppingListFailure({
              message: "The shopping list changed. Reload it before deleting.",
              operation: "delete",
              reason: "conflict",
            });
          }
          return yield* lists.delete(actor, input);
        }
      ),
      get: Effect.fn("CompanyShoppingLists.get")(function* (principal, input) {
        return (yield* accessible(principal, input, "get")).found;
      }),
      list: Effect.fn("CompanyShoppingLists.list")(
        function* (principal, input) {
          const actor = yield* buyer(principal, "list");
          if (input.ownership !== "others") {
            yield* authorize(actor, "company.shoppingLists.readOwn", "list");
          }
          if (input.ownership !== "mine") {
            yield* authorize(actor, "company.shoppingLists.readOthers", "list");
          }
          return yield* lists.list(actor, input);
        }
      ),
      update: Effect.fn("CompanyShoppingLists.update")(
        function* (principal, input) {
          const { actor, found } = yield* accessible(
            principal,
            input,
            "update"
          );
          if (Option.isNone(found)) {
            return yield* new ShoppingListFailure({
              message: "The shopping list was not found.",
              operation: "update",
              reason: "notFound",
            });
          }
          if (found.value.revision !== input.expectedRevision) {
            return yield* new ShoppingListFailure({
              message: "The shopping list changed. Reload it before saving.",
              operation: "update",
              reason: "conflict",
            });
          }
          return yield* lists.update(actor, input);
        }
      ),
    });
  })
);

export const withShoppingListAuthorization = <Services, Error, Requirements>(
  base: Layer.Layer<Services, Error, Requirements>
) => shoppingListsAuthorizationLayer.pipe(Layer.provideMerge(base));
