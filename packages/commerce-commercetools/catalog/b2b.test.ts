// @vitest-environment node

import { fileURLToPath } from "node:url";

import { createApiBuilderFromCtpClient } from "@commercetools/platform-sdk";
import { ClientBuilder } from "@commercetools/ts-client";
import { describe, expect, it } from "@effect/vitest";
import { loadCompanyCatalogSetup } from "@repo/commerce-core/catalog/files";
import { Money } from "@repo/commerce-core/domain/money";
import { Effect, Schema } from "effect";

import {
  makeCompanyCatalogDestination,
  validateCompanyCatalogBindings,
} from "./b2b";
import { variantKey } from "./mapping";

const sourceSetup = loadCompanyCatalogSetup({
  COMMERCE_B2B_ASSIGNMENTS_FILE: fileURLToPath(
    new URL("../../commerce-b2b/catalog/assignments.json", import.meta.url)
  ),
});
// This destination fixture exercises these two companies; the setup profile also includes a child Business Unit.
const setup = {
  ...sourceSetup,
  plans: sourceSetup.plans.filter(({ assignment }) =>
    ["earthworks", "warehouse"].includes(assignment.businessUnitKey)
  ),
};
const bindings = [
  {
    assignmentKey: "earthworks-trade",
    customerGroupKey: "gold-dealers",
    distributionChannelKey: "earthworks-prices",
    supplyChannelKey: "machinery-stock",
  },
  {
    assignmentKey: "warehouse-trade",
    customerGroupKey: "standard-dealers",
    distributionChannelKey: "warehouse-prices",
    supplyChannelKey: "machinery-stock",
  },
];
const Reference = Schema.Struct({ id: Schema.String, typeId: Schema.String });
const Price = Schema.Struct({
  channel: Schema.optional(Reference),
  customerGroup: Schema.optional(Reference),
  key: Schema.optional(Schema.String),
  value: Money,
});
const Variant = Schema.Struct({
  id: Schema.Int,
  key: Schema.String,
  prices: Schema.Array(Price),
  sku: Schema.String,
});
const Resource = Schema.Record(Schema.String, Schema.Json);
const strings = Schema.Array(Schema.String);
const readString = Schema.decodeUnknownSync(Schema.String);
const jsonBody = Schema.fromJsonString(Resource);

type ImportedProduct = {
  id: string;
  key: string;
  version: number;
  variants: readonly (typeof Variant.Type)[];
};
const nativeProduct = (product: ImportedProduct) => ({
  id: product.id,
  key: product.key,
  masterData: {
    staged: {
      masterVariant: product.variants[0],
      variants: product.variants.slice(1),
    },
  },
  version: product.version,
});
const list = (results: readonly object[]) =>
  Response.json({
    count: results.length,
    offset: 0,
    results,
    total: results.length,
  });
const fixture = (selectedBindings = bindings) => {
  const channels = new Map<
    string,
    { id: string; key: string; roles: readonly string[] }
  >();
  const selections = new Map<
    string,
    {
      id: string;
      key: string;
      mode: string;
      version: number;
      products: string[];
    }
  >();
  const stores = new Map<
    string,
    {
      id: string;
      key: string;
      version: number;
      distributionChannels: readonly (typeof Reference.Type)[];
      supplyChannels: readonly (typeof Reference.Type)[];
      productSelections: readonly {
        active: boolean;
        productSelection: typeof Reference.Type;
      }[];
    }
  >();
  const units = new Map<
    string,
    {
      id: string;
      key: string;
      version: number;
      storeMode: string;
      stores: { key: string; typeId: string }[];
      customerGroupAssignments?: { customerGroup: { id: string } }[];
    }
  >();
  const inventories = new Map<string, Schema.Json>();
  const products = new Map(
    setup.catalogs.b2b?.products.map((product) => [
      product.key,
      {
        id: `product-${product.key}`,
        key: product.key,
        variants: product.variants.map(
          (variant, index): typeof Variant.Type => ({
            id: index + 1,
            key: variantKey("b2b", variant.sku),
            prices: [
              {
                channel: { id: "base-distribution", typeId: "channel" },
                key: `base-${variant.sku}`,
                value: variant.price.regular,
              },
            ],
            sku: variant.sku,
          })
        ),
        version: 1,
      },
    ])
  );
  const customerGroups = new Map<string, { id: string; key: string }>();
  let writes = 0;
  const updateStore = (
    identifier: string,
    rawActions: Schema.Json | undefined
  ) => {
    const current = stores.get(identifier);
    if (!current) {
      throw new Error("Missing Store");
    }
    for (const action of Schema.decodeUnknownSync(Schema.Array(Resource))(
      rawActions
    )) {
      if (action.action === "addDistributionChannel") {
        current.distributionChannels = [
          ...current.distributionChannels,
          Schema.decodeUnknownSync(Reference)(action.distributionChannel),
        ];
      }
      if (action.action === "addProductSelection") {
        current.productSelections = [
          ...current.productSelections,
          {
            active: true,
            productSelection: Schema.decodeUnknownSync(Reference)(
              action.productSelection
            ),
          },
        ];
      }
      if (action.action === "changeProductSelectionActive") {
        current.productSelections = current.productSelections.map((entry) => ({
          ...entry,
          active: true,
        }));
      }
    }
    current.version += 1;
    return current;
  };
  const customerGroupResponse = (
    method: string,
    key: string,
    body: typeof Resource.Type
  ) => {
    if (method === "GET") {
      return list(
        [...customerGroups.values()].filter((group) => group.key === key)
      );
    }
    const group = {
      id: `group-${customerGroups.size + 1}`,
      key: readString(body.key),
    };
    customerGroups.set(group.id, group);
    return Response.json(group);
  };
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(new Request(input).url);
    const [kind, identifier, child] = url.pathname
      .replace(/^\/test\//u, "")
      .split("/");
    const method = init?.method ?? "GET";
    const where = url.searchParams.get("where") ?? "";
    const key = where.startsWith("key=")
      ? Schema.decodeUnknownSync(Schema.fromJsonString(Schema.String))(
          where.slice(4)
        )
      : "";
    const body =
      method === "POST"
        ? Schema.decodeUnknownSync(jsonBody)(
            await new Response(init?.body).text()
          )
        : {};
    if (method === "POST") {
      writes += 1;
    }
    if (kind === "customer-groups") {
      return customerGroupResponse(method, key, body);
    }
    if (kind === "graphql") {
      const variables = Schema.decodeUnknownSync(Resource)(body.variables);
      const unit = units.get(readString(variables.id));
      if (!unit) {
        throw new Error("Unknown unit");
      }
      if (readString(body.query).includes("mutation")) {
        unit.customerGroupAssignments = [
          { customerGroup: { id: readString(variables.groupId) } },
        ];
        unit.version += 1;
        return Response.json({ data: { updateBusinessUnit: unit } });
      }
      return Response.json({
        data: {
          businessUnit: {
            ...unit,
            customerGroupAssignments: unit.customerGroupAssignments ?? null,
          },
        },
      });
    }
    if (kind === "channels") {
      if (method === "GET") {
        return list(
          [...channels.values()].filter((entry) => entry.key === key)
        );
      }
      const created = {
        id: `channel-${channels.size + 1}`,
        key: readString(body.key),
        roles: Schema.decodeUnknownSync(strings)(body.roles),
      };
      channels.set(created.id, created);
      return Response.json(created);
    }
    if (kind === "products") {
      if (method === "GET") {
        return list(
          [...products.values()]
            .filter((entry) => entry.key === key)
            .map(nativeProduct)
        );
      }
      const product = [...products.values()].find(
        ({ id }) => id === identifier
      );
      if (!product) {
        throw new Error("Missing source product");
      }
      const actions = Schema.decodeUnknownSync(Schema.Array(Resource))(
        body.actions
      );
      for (const action of actions) {
        if (action.action === "setPrices") {
          product.variants = product.variants.map((variant) =>
            variant.id === action.variantId
              ? {
                  ...variant,
                  prices: Schema.decodeUnknownSync(Schema.Array(Price))(
                    action.prices
                  ),
                }
              : variant
          );
        }
      }
      product.version += 1;
      return Response.json(nativeProduct(product));
    }
    if (kind === "product-selections") {
      if (method === "GET" && !identifier) {
        return list(
          [...selections.values()].filter((entry) => entry.key === key)
        );
      }
      const current = selections.get(identifier ?? "");
      if (method === "GET" && child === "products") {
        return list(
          (current?.products ?? []).map((id) => ({
            product: { id, typeId: "product" },
          }))
        );
      }
      if (!identifier) {
        const created = {
          id: `selection-${selections.size + 1}`,
          key: readString(body.key),
          mode: readString(body.mode),
          products: [],
          version: 1,
        };
        selections.set(created.id, created);
        return Response.json(created);
      }
      if (!current) {
        throw new Error("Missing selection");
      }
      for (const action of Schema.decodeUnknownSync(Schema.Array(Resource))(
        body.actions
      )) {
        const product = Schema.decodeUnknownSync(Reference)(action.product);
        current.products =
          action.action === "addProduct"
            ? [...current.products, product.id]
            : current.products.filter((id) => id !== product.id);
      }
      current.version += 1;
      return Response.json(current);
    }
    if (kind === "stores") {
      if (method === "POST" && identifier) {
        return Response.json(updateStore(identifier, body.actions));
      }
      if (method === "GET") {
        return list([...stores.values()].filter((entry) => entry.key === key));
      }
      const created = {
        distributionChannels: Schema.decodeUnknownSync(Schema.Array(Reference))(
          body.distributionChannels
        ),
        id: `store-${stores.size + 1}`,
        key: readString(body.key),
        productSelections: Schema.decodeUnknownSync(
          Schema.Array(
            Schema.Struct({
              active: Schema.Boolean,
              productSelection: Reference,
            })
          )
        )(body.productSelections),
        supplyChannels: Schema.decodeUnknownSync(Schema.Array(Reference))(
          body.supplyChannels
        ),
        version: 1,
      };
      stores.set(created.id, created);
      return Response.json(created);
    }
    if (kind === "business-units") {
      if (method === "GET") {
        return list([...units.values()].filter((entry) => entry.key === key));
      }
      const created = {
        id: `unit-${units.size + 1}`,
        key: readString(body.key),
        storeMode: "Explicit",
        stores: Schema.decodeUnknownSync(Schema.Array(Reference))(
          body.stores
        ).map(({ id }) => ({
          key: stores.get(id)?.key ?? "missing",
          typeId: "store",
        })),
        version: 1,
      };
      units.set(created.id, created);
      return Response.json(created);
    }
    if (kind === "inventory") {
      if (method === "GET") {
        return list(
          [...inventories]
            .filter(([predicate]) => predicate === where)
            .map(([, value]) => ({ value }))
        );
      }
      const predicate = `sku=${JSON.stringify(body.sku)} and supplyChannel(id=${JSON.stringify(Schema.decodeUnknownSync(Reference)(body.supplyChannel).id)})`;
      inventories.set(predicate, body);
      return Response.json({ id: `inventory-${inventories.size}`, ...body });
    }
    throw new Error(`Unexpected SDK request: ${method} ${url.pathname}`);
  };
  const sdk = new ClientBuilder()
    .withProjectKey("test")
    .withHttpMiddleware({
      enableRetry: false,
      host: "https://api.example.test",
      httpClient: fetcher,
    })
    .build();
  const api = createApiBuilderFromCtpClient(sdk).withProjectKey({
    projectKey: "test",
  });
  const apply = makeCompanyCatalogDestination(
    Effect.succeed(api),
    selectedBindings,
    "b2b",
    setup.selling.key
  );
  return {
    apply,
    channels,
    customerGroups,
    inventories,
    products,
    selections,
    stores,
    units,
    writes: () => writes,
  };
};

describe("Commercetools company catalog import through the native SDK", () => {
  it.effect(
    "isolates company assortments and fixed prices while retaining base prices and shared inventory",
    () =>
      Effect.gen(function* () {
        const target = fixture();
        for (const plan of setup.plans) {
          yield* target.apply(plan);
        }
        const attachment = target.products.get(
          "equipment-replacement-attachment"
        );
        expect({
          assignments: [...target.units.values()].map(
            ({ customerGroupAssignments }) => customerGroupAssignments
          ),
          prices: attachment?.variants[0]?.prices.map(
            ({ customerGroup, value }) => ({
              amount: value.centAmount,
              group: customerGroup?.id,
            })
          ),
        }).toEqual({
          assignments: [
            [{ customerGroup: { id: "group-1" } }],
            [{ customerGroup: { id: "group-2" } }],
          ],
          prices: [
            { amount: 18_000, group: undefined },
            { amount: 15_000, group: "group-1" },
            { amount: 16_500, group: "group-2" },
          ],
        });
        expect(
          [...target.selections.values()].map(({ products }) => products.length)
        ).toEqual([2, 3]);
        expect({
          stores: [...target.stores.values()].map(
            ({ distributionChannels }) => distributionChannels[0]?.id
          ),
          units: [...target.units.values()].map(({ stores }) => stores[0]?.key),
        }).toEqual({
          stores: ["channel-1", "channel-3"],
          units: ["earthworks-store", "warehouse-store"],
        });
        expect(target.inventories.size).toBe(6);
        for (const plan of setup.plans) {
          yield* target.apply(plan);
        }
        expect({
          channels: target.channels.size,
          prices: target.products.get("equipment-replacement-attachment")
            ?.variants[0]?.prices.length,
          stores: target.stores.size,
          units: target.units.size,
        }).toEqual({ channels: 3, prices: 3, stores: 2, units: 2 });
      })
  );

  it.effect(
    "shares the Store sales channel while isolating prices by Business Unit Customer Group",
    () =>
      Effect.gen(function* () {
        const [first, second] = setup.plans;
        if (!first || !second) {
          throw new Error("Missing company plans");
        }
        const sharedProduct = first.products.find((product) =>
          second.products.some((other) => other.key === product.key)
        );
        if (!sharedProduct) {
          throw new Error("Missing shared product");
        }
        const productKeys: [string, ...string[]] = [sharedProduct.key];
        const products = [sharedProduct];
        const assortment = { ...first.assortment, productKeys };
        const sameStorePlans = [
          { ...first, assortment, products },
          {
            ...second,
            assortment,
            products,
            store: first.store,
          },
        ];
        const sameStoreBindings = bindings.map((binding) => ({
          ...binding,
          distributionChannelKey: "shared-sales",
        }));
        validateCompanyCatalogBindings(sameStoreBindings, sameStorePlans);
        const target = fixture(sameStoreBindings);
        for (const plan of sameStorePlans) {
          yield* target.apply(plan);
        }
        expect(target.stores.size).toBe(1);
        expect(target.channels.size).toBe(2);
        expect(
          target.products
            .get("equipment-replacement-attachment")
            ?.variants[0]?.prices.map(({ channel, customerGroup, value }) => ({
              amount: value.centAmount,
              channel: channel?.id,
              group: customerGroup?.id,
            }))
        ).toEqual([
          { amount: 18_000, channel: "base-distribution", group: undefined },
          { amount: 15_000, channel: "channel-1", group: "group-1" },
          { amount: 16_500, channel: "channel-1", group: "group-2" },
        ]);
      })
  );

  it("rejects different pricing groups for one Business Unit before provisioning", () => {
    const [first, second] = setup.plans;
    if (!first || !second) {
      throw new Error("Missing company plans");
    }
    expect(() => {
      validateCompanyCatalogBindings(bindings, [
        first,
        {
          ...second,
          assignment: {
            ...second.assignment,
            businessUnitKey: first.assignment.businessUnitKey,
          },
        },
      ]);
    }).toThrow("one consistent Customer Group per Business Unit");
  });
});
