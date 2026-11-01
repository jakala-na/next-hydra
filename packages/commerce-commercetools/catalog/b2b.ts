import { createHash } from "node:crypto";

import type {
  ByProjectKeyRequestBuilder,
  ProductSelection,
  Store as NativeStore,
  ProductSelectionUpdateAction,
  ProductUpdateAction,
} from "@commercetools/platform-sdk";
import type { CompanyCatalogPlan } from "@repo/commerce-core/catalog/company";
import { Effect, Schema } from "effect";
import { DestinationError } from "migrate-sdk";

import { assignBusinessUnitCustomerGroup } from "../company/purchasing";
import { variantKey } from "./mapping";

export const CompanyCatalogBindings = Schema.Array(
  Schema.Struct({
    assignmentKey: Schema.NonEmptyString,
    customerGroupKey: Schema.NonEmptyString,
    distributionChannelKey: Schema.NonEmptyString,
    supplyChannelKey: Schema.NonEmptyString,
  })
);
export type CompanyCatalogBindings = typeof CompanyCatalogBindings.Type;
export const validateCompanyCatalogBindings = (
  bindings: CompanyCatalogBindings,
  plans: readonly CompanyCatalogPlan[]
) => {
  if (
    bindings.length !== plans.length ||
    new Set(bindings.map(({ assignmentKey }) => assignmentKey)).size !==
      bindings.length ||
    plans.some(
      ({ assignment }) =>
        !bindings.some(({ assignmentKey }) => assignmentKey === assignment.key)
    )
  ) {
    throw new Error(
      "Set COMMERCE_B2B_BINDINGS_FILE with exactly one explicit native binding for every company catalog assignment before planning or importing"
    );
  }
  const groupsByKey = new Map<string, string>();
  const groupsByBusinessUnit = new Map<string, string>();
  const distributionByStore = new Map<string, string>();
  const keysByGroup = new Map<string, string>();
  const supplyByStore = new Map<string, string>();
  for (const plan of plans) {
    const binding = bindings.find(
      ({ assignmentKey }) => assignmentKey === plan.assignment.key
    );
    if (!binding) {
      throw new Error("Missing company catalog binding");
    }
    const group = plan.pricingGroup.key;
    if (
      (groupsByBusinessUnit.has(plan.assignment.businessUnitKey) &&
        groupsByBusinessUnit.get(plan.assignment.businessUnitKey) !==
          binding.customerGroupKey) ||
      (groupsByKey.has(group) &&
        groupsByKey.get(group) !== binding.customerGroupKey) ||
      (keysByGroup.has(binding.customerGroupKey) &&
        keysByGroup.get(binding.customerGroupKey) !== group) ||
      (distributionByStore.has(plan.store.storeKey) &&
        distributionByStore.get(plan.store.storeKey) !==
          binding.distributionChannelKey) ||
      (supplyByStore.has(plan.store.storeKey) &&
        supplyByStore.get(plan.store.storeKey) !== binding.supplyChannelKey)
    ) {
      throw new Error(
        "Company pricing groups require one consistent Customer Group per Business Unit and explicit group keys; assignments in one Store must share distribution and supply channels"
      );
    }
    groupsByBusinessUnit.set(
      plan.assignment.businessUnitKey,
      binding.customerGroupKey
    );
    groupsByKey.set(group, binding.customerGroupKey);
    keysByGroup.set(binding.customerGroupKey, group);
    distributionByStore.set(
      plan.store.storeKey,
      binding.distributionChannelKey
    );
    supplyByStore.set(plan.store.storeKey, binding.supplyChannelKey);
  }
};

const fail = (message: string) => new DestinationError({ message });
const request = <A>(operation: () => Promise<A>) =>
  Effect.tryPromise({
    catch: () =>
      fail(
        "Commercetools company catalog request failed; reconcile current resources before retrying"
      ),
    try: operation,
  });
const whereKey = (key: string) => `key=${JSON.stringify(key)}`;
const resolveCustomerGroup = (
  api: ByProjectKeyRequestBuilder,
  key: string,
  groupName: string
) =>
  Effect.gen(function* () {
    const response = yield* request(
      async () =>
        await api
          .customerGroups()
          .get({ queryArgs: { limit: 2, where: whereKey(key) } })
          .execute()
    );
    if (response.body.results.length > 1) {
      return yield* fail("Ambiguous native Customer Group key");
    }
    return (
      response.body.results[0] ??
      (yield* request(
        async () =>
          await api
            .customerGroups()
            .post({ body: { groupName, key } })
            .execute()
      )).body
    );
  });

const usesCompanyCatalog = (
  store: NativeStore,
  distributionId: string,
  supplyId: string
) =>
  store.distributionChannels.length === 1 &&
  store.distributionChannels[0]?.id === distributionId &&
  store.supplyChannels.length === 1 &&
  store.supplyChannels[0]?.id === supplyId;

/** Company pricing groups and assortments share a native Store without changing employee profiles. */
export const makeCompanyCatalogDestination =
  (
    client: Effect.Effect<ByProjectKeyRequestBuilder, DestinationError>,
    bindings: CompanyCatalogBindings,
    sourceCatalog: string,
    sellingKey: string
  ) =>
  (plan: CompanyCatalogPlan) =>
    Effect.gen(function* () {
      const matches = bindings.filter(
        ({ assignmentKey }) => assignmentKey === plan.assignment.key
      );
      const [binding] = matches;
      if (matches.length !== 1 || !binding) {
        return yield* fail(
          `Exactly one catalog binding is required for ${plan.assignment.key}`
        );
      }
      const api = yield* client;
      const selectionKey = `company-catalog-${sellingKey}-${plan.assortment.key}`;
      const priceKey = (sku: string) =>
        `company-pricing-${createHash("sha256")
          .update(
            JSON.stringify([
              sellingKey,
              plan.pricingGroup.key,
              binding.distributionChannelKey,
              plan.priceList.currency,
              sku,
            ])
          )
          .digest("hex")}`;
      const channels = yield* Effect.forEach(
        [
          {
            key: binding.distributionChannelKey,
            role: "ProductDistribution" as const,
          },
          { key: binding.supplyChannelKey, role: "InventorySupply" as const },
        ],
        ({ key, role }) =>
          Effect.gen(function* () {
            const found = (yield* request(
              async () =>
                await api
                  .channels()
                  .get({ queryArgs: { limit: 2, where: whereKey(key) } })
                  .execute()
            )).body.results;
            const [current] = found;
            if (
              found.length > 1 ||
              (current && !current.roles.includes(role))
            ) {
              return yield* fail(
                `Channel ${key} has ambiguous identity or incompatible roles`
              );
            }
            return (
              current ??
              (yield* request(
                async () =>
                  await api
                    .channels()
                    .post({ body: { key, roles: [role] } })
                    .execute()
              )).body
            );
          })
      );
      const [distribution, supply] = channels;
      if (!distribution || !supply) {
        return yield* fail("Channel provisioning did not return both channels");
      }
      const customerGroup = yield* resolveCustomerGroup(
        api,
        binding.customerGroupKey,
        plan.pricingGroup.key
      );
      const [initialSelection] = (yield* request(
        async () =>
          await api
            .productSelections()
            .get({ queryArgs: { limit: 2, where: whereKey(selectionKey) } })
            .execute()
      )).body.results;
      let selection: ProductSelection =
        initialSelection ??
        (yield* request(
          async () =>
            await api
              .productSelections()
              .post({
                body: {
                  key: selectionKey,
                  mode: "Individual",
                  name: { [plan.store.locale]: selectionKey },
                },
              })
              .execute()
        )).body;
      if (selection.mode !== "Individual") {
        return yield* fail(
          `Selection ${selectionKey} must use Individual mode`
        );
      }
      const stores = (yield* request(
        async () =>
          await api
            .stores()
            .get({
              queryArgs: { limit: 2, where: whereKey(plan.store.storeKey) },
            })
            .execute()
      )).body.results;
      let [store] = stores;
      if (stores.length > 1) {
        return yield* fail("Ambiguous native Store");
      }
      if (
        store &&
        (store.distributionChannels.length !== 1 ||
          store.distributionChannels[0]?.id !== distribution.id ||
          store.supplyChannels.length !== 1 ||
          store.supplyChannels[0]?.id !== supply.id)
      ) {
        return yield* fail(
          `Store ${plan.store.storeKey} must use the declared distribution and supply channels`
        );
      }
      const productIds: string[] = [];
      for (const product of plan.products) {
        const result = (yield* request(
          async () =>
            await api
              .products()
              .get({ queryArgs: { limit: 2, where: whereKey(product.key) } })
              .execute()
        )).body.results;
        const [imported] = result;
        if (result.length !== 1 || !imported) {
          return yield* fail(
            `Import source product ${product.key} before its company catalogs`
          );
        }
        let current = imported;
        productIds.push(current.id);
        const nativeVariants = [
          current.masterData.staged.masterVariant,
          ...current.masterData.staged.variants,
        ];
        const actions: ProductUpdateAction[] = [];
        for (const variant of product.variants) {
          const native = nativeVariants.find(({ sku }) => sku === variant.sku);
          const fixed = plan.priceList.prices.find(
            ({ sku }) => sku === variant.sku
          );
          if (
            !native ||
            native.key !== variantKey(sourceCatalog, variant.sku) ||
            !fixed
          ) {
            return yield* fail(`Unmapped or foreign variant ${variant.sku}`);
          }
          const inventory = (yield* request(
            async () =>
              await api
                .inventory()
                .get({
                  queryArgs: {
                    limit: 2,
                    where: `sku=${JSON.stringify(variant.sku)} and supplyChannel(id=${JSON.stringify(supply.id)})`,
                  },
                })
                .execute()
          )).body.results;
          if (inventory.length > 1) {
            return yield* fail(`Ambiguous inventory entry for ${variant.sku}`);
          }
          if (!inventory.length) {
            yield* request(
              async () =>
                await api
                  .inventory()
                  .post({
                    body: {
                      quantityOnStock: variant.quantity,
                      sku: variant.sku,
                      supplyChannel: { id: supply.id, typeId: "channel" },
                    },
                  })
                  .execute()
            );
          }
          const collision = (native.prices ?? []).find(
            (price) =>
              price.channel?.id === distribution.id &&
              price.customerGroup?.id === customerGroup.id &&
              price.value.currencyCode === plan.priceList.currency &&
              price.key !== priceKey(variant.sku)
          );
          if (collision) {
            return yield* fail(
              `A separately managed price already exists for ${variant.sku} in ${distribution.key}`
            );
          }
          actions.push({
            action: "setPrices",
            prices: [
              ...(native.prices ?? []).filter(
                ({ key }) => key !== priceKey(variant.sku)
              ),
              {
                channel: { id: distribution.id, typeId: "channel" },
                customerGroup: {
                  id: customerGroup.id,
                  typeId: "customer-group",
                },
                key: priceKey(variant.sku),
                value: {
                  centAmount: fixed.centAmount,
                  currencyCode: plan.priceList.currency,
                },
              },
            ],
            variantId: native.id,
          });
        }
        current = (yield* request(
          async () =>
            await api
              .products()
              .withId({ ID: current.id })
              .post({ body: { actions, version: current.version } })
              .execute()
        )).body;
        yield* request(
          async () =>
            await api
              .products()
              .withId({ ID: current.id })
              .post({
                body: {
                  actions: [{ action: "publish" }],
                  version: current.version,
                },
              })
              .execute()
        );
      }
      const existing = (yield* request(
        async () =>
          await api
            .productSelections()
            .withId({ ID: selection.id })
            .products()
            .get({ queryArgs: { limit: 500, withTotal: true } })
            .execute()
      )).body;
      if (
        existing.total === undefined ||
        existing.total > existing.results.length
      ) {
        return yield* fail(
          "Company assortment exceeds the supported 500-product reconciliation read"
        );
      }
      const selectionActions: ProductSelectionUpdateAction[] = [
        ...existing.results
          .filter(({ product }) => !productIds.includes(product.id))
          .map(
            ({ product }): ProductSelectionUpdateAction => ({
              action: "removeProduct",
              product,
            })
          ),
        ...productIds
          .filter(
            (id) => !existing.results.some(({ product }) => product.id === id)
          )
          .map(
            (id): ProductSelectionUpdateAction => ({
              action: "addProduct",
              product: { id, typeId: "product" },
            })
          ),
      ];
      if (selectionActions.length) {
        selection = (yield* request(
          async () =>
            await api
              .productSelections()
              .withId({ ID: selection.id })
              .post({
                body: { actions: selectionActions, version: selection.version },
              })
              .execute()
        )).body;
      }
      store ??= (yield* request(
        async () =>
          await api
            .stores()
            .post({
              body: {
                distributionChannels: [
                  { id: distribution.id, typeId: "channel" },
                ],
                key: plan.store.storeKey,
                languages: [plan.store.locale],
                name: {
                  [plan.store.locale]:
                    plan.store.displayName ?? plan.store.storeKey,
                },
                productSelections: [
                  {
                    active: true,
                    productSelection: {
                      id: selection.id,
                      typeId: "product-selection",
                    },
                  },
                ],
                supplyChannels: [{ id: supply.id, typeId: "channel" }],
              },
            })
            .execute()
      )).body;
      if (!usesCompanyCatalog(store, distribution.id, supply.id)) {
        return yield* fail(
          `Store ${plan.store.storeKey} must use the declared distribution and supply channels`
        );
      }
      const assigned = store.productSelections.find(
        (entry) => entry.productSelection.id === selection.id
      );
      if (!assigned?.active) {
        yield* request(
          async () =>
            await api
              .stores()
              .withId({ ID: store.id })
              .post({
                body: {
                  actions: [
                    {
                      action: assigned
                        ? "changeProductSelectionActive"
                        : "addProductSelection",
                      active: true,
                      productSelection: {
                        id: selection.id,
                        typeId: "product-selection",
                      },
                    },
                  ],
                  version: store.version,
                },
              })
              .execute()
        );
      }
      const units = (yield* request(
        async () =>
          await api
            .businessUnits()
            .get({
              queryArgs: {
                limit: 2,
                where: whereKey(plan.assignment.businessUnitKey),
              },
            })
            .execute()
      )).body.results;
      let [unit] = units;
      if (units.length > 1) {
        return yield* fail("Ambiguous Business Unit key");
      }
      if (unit) {
        const existingUnit = unit;
        if (unit.storeMode !== "Explicit") {
          return yield* fail(
            "Company catalog import requires explicit Business Unit Stores"
          );
        }
        if (
          !(unit.stores ?? []).some(({ key }) => key === plan.store.storeKey)
        ) {
          yield* request(
            async () =>
              await api
                .businessUnits()
                .withId({ ID: existingUnit.id })
                .post({
                  body: {
                    actions: [
                      {
                        action: "addStore",
                        store: { id: store.id, typeId: "store" },
                      },
                    ],
                    version: existingUnit.version,
                  },
                })
                .execute()
          );
        }
      } else {
        unit = (yield* request(
          async () =>
            await api
              .businessUnits()
              .post({
                body: {
                  key: plan.assignment.businessUnitKey,
                  name: plan.assignment.businessUnitKey,
                  status: "Active",
                  stores: [{ id: store.id, typeId: "store" }],
                  unitType: "Company",
                },
              })
              .execute()
        )).body;
      }
      yield* assignBusinessUnitCustomerGroup(
        api,
        unit.id,
        customerGroup.id
      ).pipe(
        Effect.mapError(() =>
          fail(
            "Company purchasing assignment could not be confirmed; retry the catalog import to reconcile it."
          )
        )
      );
    });
