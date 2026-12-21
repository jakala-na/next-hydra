import type {
  ByProjectKeyRequestBuilder,
  ShoppingList as NativeList,
  ShoppingListUpdateAction,
} from "@commercetools/platform-sdk";
import type {
  ShoppingListBuyer,
  ShoppingListReadInput,
} from "@repo/commerce-core/domain/shopping-list";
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
} from "@repo/commerce-core/domain/shopping-list";
import {
  changeShoppingList,
  ownsShoppingList,
  readShoppingListCursor,
  shoppingListCursor,
  shoppingListOwnership,
} from "@repo/commerce-core/domain/shopping-list-operations";
import { ShoppingLists } from "@repo/commerce-core/services/shopping-lists";
import { DateTime, Effect, Layer, Option, Schema } from "effect";

import { commercetoolsRestClientLayer } from "../client/layers";
import { CommercetoolsRestClient } from "../client/rest-client";
import {
  isCommercetoolsAccessDenied,
  isCommercetoolsClientFailure,
  isConcurrentModification,
  hasCommercetoolsErrorCode,
} from "../client/versioned-write";
import {
  resolveVariantReference,
  variantReference,
} from "../product/variant-reference";

const failureReason = (
  operation: ShoppingListFailure["operation"],
  cause: unknown
): ShoppingListFailure["reason"] => {
  if (cause instanceof Schema.SchemaError) {
    return "invalidData";
  }
  if (
    isCommercetoolsAccessDenied(cause) ||
    hasCommercetoolsErrorCode(
      cause,
      "AssociateMissingPermission",
      "AssociateIsNotAssignedToBusinessUnit"
    )
  ) {
    return "accessDenied";
  }
  if (
    isConcurrentModification(cause) ||
    hasCommercetoolsErrorCode(cause, "DuplicateField")
  ) {
    return "conflict";
  }
  if (
    hasCommercetoolsErrorCode(cause, "ResourceNotFound") ||
    Schema.is(Schema.Struct({ statusCode: Schema.Literal(404) }))(cause)
  ) {
    return "notFound";
  }
  if (isCommercetoolsClientFailure(cause)) {
    return "invalidInput";
  }
  return operation === "get" || operation === "list"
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
          message:
            "Shopping lists could not be read or changed in commercetools.",
          operation,
          reason: failureReason(operation, cause),
        });
type NativeBuyer = ShoppingListBuyer & { readonly customerId: string };

const quote = (value: string) => JSON.stringify(value);
/** Native keys are project-global; native customer/company UUIDs disambiguate each Store-scoped list. */
const favoritesKey = (
  principal: NativeBuyer,
  storeKey: string,
  customerId: string = principal.customerId
) =>
  principal.businessUnit === undefined
    ? `favorites_customer_${storeKey}_${customerId}`
    : `favorites_company_${storeKey}_${principal.businessUnit.id}_${customerId}`;
const purpose = (principal: NativeBuyer, native: NativeList) =>
  native.customer &&
  native.key ===
    favoritesKey(principal, native.store?.key ?? "", native.customer.id)
    ? ("favorites" as const)
    : ("shopping" as const);
const request = (
  api: ByProjectKeyRequestBuilder,
  principal: NativeBuyer,
  storeKey: string
) =>
  principal.businessUnit === undefined
    ? api.inStoreKeyWithStoreKeyValue({ storeKey }).shoppingLists()
    : api
        .asAssociate()
        .withAssociateIdValue({ associateId: principal.customerId })
        .inBusinessUnitKeyWithBusinessUnitKeyValue({
          businessUnitKey: principal.businessUnit.key,
        })
        .shoppingLists();
const fromNative = (principal: NativeBuyer, native: NativeList) =>
  Effect.try({
    catch: failure("get"),
    try: () => ({
      createdAt: DateTime.toDateUtc(DateTime.makeUnsafe(native.createdAt)),
      description: native.description,
      id: native.id,
      items: native.lineItems.map((line) => ({
        addedAt: new Date(line.addedAt),
        id: line.id,
        quantity: line.quantity,
        variantId: variantReference(
          line.productId,
          line.variantId ?? line.variant?.id ?? 0
        ),
      })),
      name: native.name,
      ownership: native.businessUnit
        ? {
            _tag: "BusinessUnit",
            authUserId:
              native.customer?.id === principal.customerId
                ? principal.authUserId
                : undefined,
            businessUnitId:
              principal.businessUnit !== undefined &&
              native.businessUnit.key === principal.businessUnit.key
                ? principal.businessUnit.id
                : undefined,
          }
        : {
            _tag: "Customer",
            authUserId:
              native.customer?.id === principal.customerId
                ? principal.authUserId
                : undefined,
          },
      purpose: purpose(principal, native),
      revision: String(native.version),
      storeKey: native.store?.key,
      updatedAt: DateTime.toDateUtc(DateTime.makeUnsafe(native.lastModifiedAt)),
    }),
  }).pipe(Effect.flatMap(Schema.decodeUnknownEffect(ShoppingList)));
const nativeVariant = (
  variantId: Parameters<typeof resolveVariantReference>[0]
): Effect.Effect<
  { readonly productId: string; readonly variantId: number },
  ShoppingListFailure
> => {
  const reference = resolveVariantReference(variantId);
  return Option.isSome(reference)
    ? Effect.succeed(reference.value)
    : Effect.fail(
        new ShoppingListFailure({
          message:
            "The saved variant reference is not a commercetools variant.",
          operation: "update",
          reason: "invalidInput",
        })
      );
};
const nativeVersion = (revision: string, operation: "update" | "delete") =>
  /^[1-9]\d*$/u.test(revision) && Number.isSafeInteger(Number(revision))
    ? Effect.succeed(Number(revision))
    : Effect.fail(
        new ShoppingListFailure({
          message: "The shopping list revision is invalid.",
          operation,
          reason: "invalidInput",
        })
      );
const guardLimit = (list: ShoppingList, operation: "create" | "update") =>
  list.items.length <= 250
    ? Effect.void
    : Effect.fail(
        new ShoppingListFailure({
          message:
            "A commercetools shopping list can contain at most 250 product lines.",
          operation,
          reason: "limitExceeded",
        })
      );

export const shoppingListsLayerWithClient = Layer.effect(
  ShoppingLists,
  Effect.gen(function* () {
    const { apiRoot } = yield* CommercetoolsRestClient;
    const resolveBuyer = Effect.fn("CommercetoolsShoppingLists.resolveBuyer")(
      function* (buyer: ShoppingListBuyer) {
        const response = yield* Effect.tryPromise({
          catch: failure("get"),
          try: async () =>
            await apiRoot
              .customers()
              .get({
                queryArgs: {
                  limit: 2,
                  where: `externalId=${quote(buyer.authUserId)}`,
                },
              })
              .execute(),
        });
        const [customer] = response.body.results;
        if (
          !customer ||
          response.body.results.length !== 1 ||
          customer.externalId !== buyer.authUserId
        ) {
          return yield* new ShoppingListFailure({
            message: "The authenticated user has no linked commerce customer.",
            operation: "get",
            reason: "accessDenied",
          });
        }
        return { ...buyer, customerId: customer.id };
      }
    );
    const get = Effect.fn("CommercetoolsShoppingLists.get")(
      function* (principal: NativeBuyer, input: ShoppingListReadInput) {
        const native = yield* Effect.tryPromise({
          catch: failure("get"),
          try: async () => {
            const endpoint = request(apiRoot, principal, input.storeKey);
            if (!("id" in input) || principal.businessUnit !== undefined) {
              const lookup =
                "id" in input
                  ? `id=${quote(input.id)}`
                  : `key=${quote(favoritesKey(principal, input.storeKey))}`;
              const predicates = [
                lookup,
                `store(key=${quote(input.storeKey)})`,
              ];
              if (principal.businessUnit !== undefined) {
                predicates.push(
                  `businessUnit(key=${quote(principal.businessUnit.key)})`
                );
              }
              if (!("id" in input)) {
                predicates.push(`customer(id=${quote(principal.customerId)})`);
              }
              const response = await endpoint
                .get({
                  queryArgs: {
                    expand: ["lineItems[*].variant"],
                    limit: 1,
                    where: predicates,
                    withTotal: false,
                  },
                })
                .execute();
              return response.body.results[0];
            }
            const response = await endpoint
              .withId({ ID: input.id })
              .get({ queryArgs: { expand: ["lineItems[*].variant"] } })
              .execute();
            return response.body;
          },
        }).pipe(
          Effect.map(Option.fromUndefinedOr),
          Effect.catchTag("ShoppingListFailure", (error) =>
            error.reason === "notFound"
              ? Effect.succeed(Option.none<NativeList>())
              : Effect.fail(error)
          )
        );
        if (Option.isNone(native)) {
          return Option.none<ShoppingList>();
        }
        // Check native scope before projecting provider Business Unit identity.
        const row = native.value;
        if (
          row.store?.key !== input.storeKey ||
          (principal.businessUnit === undefined
            ? row.businessUnit !== undefined ||
              row.customer?.id !== principal.customerId
            : row.businessUnit?.key !== principal.businessUnit.key)
        ) {
          return Option.none<ShoppingList>();
        }
        const list = yield* fromNative(principal, row);
        return ownsShoppingList(principal, input, list)
          ? Option.some(list)
          : Option.none<ShoppingList>();
      },
      Effect.mapError(failure("get"))
    );
    const requireCurrent = Effect.fn(
      "CommercetoolsShoppingLists.requireCurrent"
    )(function* (
      principal: NativeBuyer,
      input: DeleteShoppingListInput,
      operation: "update" | "delete"
    ) {
      const found = yield* get(principal, input);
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
    });
    return ShoppingLists.of({
      create: Effect.fn("CommercetoolsShoppingLists.create")(
        function* (buyer, raw) {
          const principal = yield* resolveBuyer(buyer);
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
          const seed: ShoppingList = {
            ...draft,
            createdAt: now,
            id: ShoppingListId.make("new"),
            items: [],
            ownership: shoppingListOwnership(principal),
            purpose: draft.purpose ?? "shopping",
            revision: ShoppingListRevision.make("new"),
            updatedAt: now,
          };
          const normalized = yield* changeShoppingList(
            seed,
            draft.items.map((item) => ({ _tag: "AddItem", ...item })),
            principal.authUserId,
            now
          );
          yield* guardLimit(normalized, "create");
          const lineItems = yield* Effect.all(
            normalized.items.map((item) =>
              nativeVariant(item.variantId).pipe(
                Effect.map((reference) => ({
                  ...reference,
                  quantity: item.quantity,
                }))
              )
            )
          );
          const response = yield* Effect.tryPromise({
            catch: failure("create"),
            try: async () =>
              await request(apiRoot, principal, draft.storeKey)
                .post({
                  body: {
                    key:
                      draft.purpose === "favorites"
                        ? favoritesKey(principal, draft.storeKey)
                        : undefined,
                    name: draft.name,
                    ...(draft.description
                      ? { description: draft.description }
                      : {}),
                    customer: { id: principal.customerId, typeId: "customer" },
                    store: { key: draft.storeKey, typeId: "store" },
                    ...(principal.businessUnit === undefined
                      ? {}
                      : {
                          businessUnit: {
                            key: principal.businessUnit.key,
                            typeId: "business-unit",
                          },
                        }),
                    lineItems,
                  },
                })
                .execute(),
          });
          return yield* fromNative(principal, response.body).pipe(
            Effect.mapError(
              (cause) =>
                new ShoppingListFailure({
                  cause,
                  message:
                    "The list may have been saved, but its response could not be read. Refresh before retrying.",
                  operation: "create",
                  reason: "outcomeUnknown",
                })
            )
          );
        },
        Effect.mapError(failure("create"))
      ),
      delete: Effect.fn("CommercetoolsShoppingLists.delete")(
        function* (buyer, raw) {
          const principal = yield* resolveBuyer(buyer);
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
          yield* requireCurrent(principal, input, "delete");
          const version = yield* nativeVersion(
            input.expectedRevision,
            "delete"
          );
          yield* Effect.tryPromise({
            catch: failure("delete"),
            try: async () =>
              await request(apiRoot, principal, input.storeKey)
                .withId({ ID: input.id })
                .delete({ queryArgs: { version } })
                .execute(),
          });
        },
        Effect.mapError(failure("delete"))
      ),
      get: Effect.fn("CommercetoolsShoppingLists.read")((buyer, input) =>
        resolveBuyer(buyer).pipe(
          Effect.flatMap((principal) => get(principal, input))
        )
      ),
      list: Effect.fn("CommercetoolsShoppingLists.list")(
        function* (buyer, raw) {
          const principal = yield* resolveBuyer(buyer);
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
          const predicates = [
            `store(key=${quote(input.storeKey)})`,
            principal.businessUnit === undefined
              ? `customer(id=${quote(principal.customerId)}) and businessUnit is not defined`
              : `businessUnit(key=${quote(principal.businessUnit.key)})`,
          ];
          if (input.ownership === "mine") {
            predicates.push(`customer(id=${quote(principal.customerId)})`);
          }
          if (input.ownership === "others") {
            predicates.push(
              `(customer is not defined or customer(id!=${quote(principal.customerId)}))`
            );
          }
          if (cursor) {
            const date = quote(DateTime.formatIso(cursor.createdAt));
            predicates.push(
              `(createdAt < ${date} or (createdAt = ${date} and id < ${quote(cursor.id)}))`
            );
          }
          const response = yield* Effect.tryPromise({
            catch: failure("list"),
            try: async () =>
              await request(apiRoot, principal, input.storeKey)
                .get({
                  queryArgs: {
                    limit: input.limit + 1,
                    sort: ["createdAt desc", "id desc"],
                    where: predicates,
                    withTotal: false,
                  },
                })
                .execute(),
          });
          const summaries = yield* Effect.forEach(
            response.body.results.slice(0, input.limit),
            (row) =>
              Schema.decodeUnknownEffect(ShoppingListSummary)({
                createdAt: new Date(row.createdAt),
                description: row.description,
                id: row.id,
                itemCount: row.lineItems.length,
                name: row.name,
                ownership: row.businessUnit
                  ? {
                      _tag: "BusinessUnit",
                      authUserId:
                        row.customer?.id === principal.customerId
                          ? principal.authUserId
                          : undefined,
                      businessUnitId:
                        principal.businessUnit !== undefined &&
                        row.businessUnit.key === principal.businessUnit.key
                          ? principal.businessUnit.id
                          : undefined,
                    }
                  : {
                      _tag: "Customer",
                      authUserId:
                        row.customer?.id === principal.customerId
                          ? principal.authUserId
                          : undefined,
                    },
                purpose: purpose(principal, row),
                revision: String(row.version),
                storeKey: row.store?.key,
                updatedAt: new Date(row.lastModifiedAt),
              })
          );
          const last = summaries.at(-1);
          return {
            items: summaries,
            ...(response.body.results.length > input.limit && last
              ? { nextCursor: shoppingListCursor(last) }
              : {}),
          };
        },
        Effect.mapError(failure("list"))
      ),
      update: Effect.fn("CommercetoolsShoppingLists.update")(
        function* (buyer, raw) {
          const principal = yield* resolveBuyer(buyer);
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
          const current = yield* requireCurrent(principal, input, "update");
          const next = yield* changeShoppingList(
            current,
            input.actions,
            principal.authUserId,
            yield* DateTime.nowAsDate
          );
          yield* guardLimit(next, "update");
          const actions: ShoppingListUpdateAction[] = [];
          if (input.actions.some((action) => action._tag === "SetName")) {
            actions.push({ action: "changeName", name: next.name });
          }
          if (
            input.actions.some((action) => action._tag === "SetDescription")
          ) {
            actions.push({
              action: "setDescription",
              ...(next.description ? { description: next.description } : {}),
            });
          }
          for (const line of current.items) {
            const saved = next.items.find((item) => item.id === line.id);
            if (!saved) {
              actions.push({ action: "removeLineItem", lineItemId: line.id });
            } else if (saved.quantity !== line.quantity) {
              actions.push({
                action: "changeLineItemQuantity",
                lineItemId: line.id,
                quantity: saved.quantity,
              });
            }
          }
          for (const line of next.items) {
            if (!current.items.some((item) => item.id === line.id)) {
              actions.push({
                action: "addLineItem",
                ...(yield* nativeVariant(line.variantId)),
                quantity: line.quantity,
              });
            }
          }
          if (!actions.length) {
            actions.push({ action: "changeName", name: current.name });
          }
          const version = yield* nativeVersion(
            input.expectedRevision,
            "update"
          );
          const response = yield* Effect.tryPromise({
            catch: failure("update"),
            try: async () =>
              await request(apiRoot, principal, input.storeKey)
                .withId({ ID: input.id })
                .post({ body: { actions, version } })
                .execute(),
          });
          return yield* fromNative(principal, response.body).pipe(
            Effect.mapError(
              (cause) =>
                new ShoppingListFailure({
                  cause,
                  message:
                    "The list may have been saved, but its response could not be read. Refresh before retrying.",
                  operation: "update",
                  reason: "outcomeUnknown",
                })
            )
          );
        },
        Effect.mapError(failure("update"))
      ),
    });
  })
);
export const shoppingListsLayer = shoppingListsLayerWithClient.pipe(
  Layer.provide(commercetoolsRestClientLayer)
);
