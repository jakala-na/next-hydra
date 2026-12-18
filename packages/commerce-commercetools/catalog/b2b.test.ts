// @vitest-environment node

import { createApiBuilderFromCtpClient } from "@commercetools/platform-sdk";
import { ClientBuilder } from "@commercetools/ts-client";
import { describe, expect, it, layer } from "@effect/vitest";
import {
  makeJsonMigration,
  ProvisionedResource,
} from "@repo/cli-core/json-migrations";
import { provisionMigrationGroup } from "@repo/cli-core/provision-migrations";
import { Money } from "@repo/commerce-core/domain/money";
import { CommerceLocale } from "@repo/commerce-core/store";
import { loadCompanyCatalogSetup } from "@repo/commerce-data/catalog/files";
import { Effect, Schema } from "effect";
import { MigrationDefinitionRegistry, MigrationStore } from "migrate-sdk";
import { InMemoryMigrationStore } from "migrate-sdk/stores/in-memory";

import { validateCompanyCatalogBindings } from "./b2b";
import bindings from "./b2b-bindings.example.json";
import { makeCompanyCatalogMigrations } from "./company-migrations";
import { makeCatalogSdk } from "./destination";
import { variantKey } from "./mapping";
import { makeMarketInventoryMigration } from "./market-inventory";
import { makeProjectSetupMigrations } from "./project-setup";
import { testTracking } from "./tracking.test-fixture";

const setup = loadCompanyCatalogSetup({
  assignmentsFile: new URL(
    "../../commerce-b2b/catalog/assignments.json",
    import.meta.url
  ),
});
const Reference = Schema.Struct({ id: Schema.String, typeId: Schema.String });
const PriceDraft = Schema.Struct({
  channel: Schema.optional(Reference),
  customerGroup: Schema.optional(Reference),
  key: Schema.optional(Schema.String),
  value: Money,
});
const Price = Schema.Struct({ ...PriceDraft.fields, id: Schema.String });
const Variant = Schema.Struct({
  id: Schema.Int,
  key: Schema.String,
  prices: Schema.Array(Price),
  sku: Schema.String,
});
const Resource = Schema.Record(Schema.String, Schema.Json);
const strings = Schema.Array(Schema.String);
const localizedName = Schema.Record(Schema.String, Schema.String);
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
    current: {
      masterVariant: product.variants[0],
      variants: product.variants.slice(1),
    },
    published: true,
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
const fixture = (storeContexts = setup.storeSetup.stores) => {
  const channels = new Map<
    string,
    { id: string; key: string; roles: readonly string[]; version: number }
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
      languages?: readonly string[];
      name?: Readonly<Record<string, string>>;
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
  const inventories = new Map<string, Readonly<Record<string, Schema.Json>>>();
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
                id: `base-${variant.sku}`,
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
      version: 1,
    };
    customerGroups.set(group.id, group);
    return Response.json(group);
  };
  const productResponse = (
    method: string,
    identifier: string | undefined,
    body: typeof Resource.Type
  ) => {
    const product = [...products.values()].find(({ id }) => id === identifier);
    if (!product) {
      throw new Error("Missing source product");
    }
    if (method === "GET") {
      return Response.json(nativeProduct(product));
    }
    const actions = Schema.decodeUnknownSync(Schema.Array(Resource))(
      body.actions
    );
    for (const action of actions) {
      if (action.staged !== false) {
        throw new Error(
          "Company prices must update the live Product without publishing"
        );
      }
      if (action.action === "addPrice") {
        const price = Schema.decodeUnknownSync(PriceDraft)(action.price);
        product.variants = product.variants.map((variant) =>
          variant.id === action.variantId
            ? {
                ...variant,
                prices: [
                  ...variant.prices,
                  { ...price, id: price.key ?? "missing" },
                ],
              }
            : variant
        );
      } else if (action.action === "changePrice") {
        const price = Schema.decodeUnknownSync(PriceDraft)(action.price);
        product.variants = product.variants.map((variant) => ({
          ...variant,
          prices: variant.prices.map((existing) =>
            existing.id === action.priceId
              ? { ...price, id: existing.id }
              : existing
          ),
        }));
      } else {
        throw new Error(
          `Unexpected company Product action ${JSON.stringify(action.action)}`
        );
      }
    }
    product.version += 1;
    return Response.json(nativeProduct(product));
  };
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(new Request(input).url);
    const [kind, identifier, child] = url.pathname
      .replace(/^\/test\//u, "")
      .split("/");
    const method = init?.method ?? "GET";
    const where = url.searchParams.get("where") ?? "";
    const key = where.startsWith("key=")
      ? Schema.decodeSync(Schema.fromJsonString(Schema.String))(where.slice(4))
      : "";
    const body =
      method === "POST"
        ? Schema.decodeSync(jsonBody)(await new Response(init?.body).text())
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
        version: 1,
      };
      channels.set(created.id, created);
      return Response.json(created);
    }
    if (kind === "products") {
      return productResponse(method, identifier, body);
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
        return Response.json({ ...created, productCount: 0 });
      }
      if (!current) {
        throw new Error("Missing selection");
      }
      if (method === "GET") {
        return Response.json({
          ...current,
          productCount: current.products.length,
        });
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
      return Response.json({
        ...current,
        productCount: current.products.length,
      });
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
        languages: Schema.decodeUnknownSync(strings)(body.languages),
        name: Schema.decodeUnknownSync(localizedName)(body.name),
        productSelections: [],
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
      return Response.json({ ...created, unitType: "Company" });
    }
    if (kind === "inventory") {
      if (method === "GET") {
        return list(
          [...inventories]
            .filter(([predicate]) => predicate === where)
            .map(([, value]) => value)
        );
      }
      const predicate = `sku=${JSON.stringify(body.sku)} and supplyChannel(id=${JSON.stringify(Schema.decodeUnknownSync(Reference)(body.supplyChannel).id)})`;
      const entry = {
        id: `inventory-${inventories.size + 1}`,
        ...body,
        version: 1,
      };
      inventories.set(predicate, entry);
      return Response.json(entry);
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
  const client = Effect.succeed(
    makeCatalogSdk(createApiBuilderFromCtpClient(sdk), "test")
  );
  const store = InMemoryMigrationStore.layer();
  const registry = Effect.gen(function* () {
    const project = yield* makeProjectSetupMigrations({
      bindings,
      client,
      readSetup: Effect.succeed({ plans: setup.plans, stores: storeContexts }),
      store,
    });
    const sourceProducts = yield* makeJsonMigration({
      destination: {
        entity: ProvisionedResource,
        reference: (product) => product,
        write: (key) => Effect.succeed({ id: `product-${key}`, key }),
      },
      group: "b2b",
      id: "b2b-products",
      input: {
        items: [...products.keys()],
        key: (key) => key,
        schema: Schema.String,
      },
      revision: "fixture-v1",
      store,
    });
    const stock = makeMarketInventoryMigration({
      bindings,
      catalog: "b2b",
      channels: project.channels,
      client: client.pipe(
        Effect.map((catalogSdk) => ({
          ...catalogSdk,
          distributionChannelId: "base-distribution",
          storeKey: "base-store",
          supplyChannelId: "base-supply",
        }))
      ),
      group: "b2b-companies",
      products: sourceProducts,
      readPlans: Effect.succeed(setup.plans),
      store,
    });
    const company = yield* makeCompanyCatalogMigrations({
      bindings,
      channels: project.channels,
      client,
      group: "company-fixture",
      products: sourceProducts,
      readPlans: Effect.succeed(setup.plans),
      sourceCatalog: "b2b",
      store,
      storeSetupKey: setup.storeSetup.key,
      stores: project.stores,
    });
    return MigrationDefinitionRegistry.make({
      definitions: [...project.definitions, sourceProducts, stock, ...company],
    });
  });
  const prepare = registry.pipe(
    Effect.flatMap((migrationRegistry) =>
      provisionMigrationGroup(migrationRegistry, "project-setup")
    )
  );
  const seedInventory = registry.pipe(
    Effect.flatMap((migrationRegistry) =>
      provisionMigrationGroup(migrationRegistry, "b2b-companies")
    )
  );
  return {
    apply: registry.pipe(
      Effect.flatMap((migrationRegistry) =>
        provisionMigrationGroup(migrationRegistry, "company-fixture")
      )
    ),
    channelStates: registry.pipe(
      Effect.flatMap((migrationRegistry) =>
        MigrationStore.pipe(
          Effect.flatMap((state) => {
            const definition = migrationRegistry
              .definitions()
              .find(({ id }) => id === "commercetools-channels");
            return definition
              ? state.listItemStates(definition.id)
              : Effect.die("Missing Channel migration");
          }),
          Effect.provide(store)
        )
      )
    ),
    channels,
    customerGroups,
    inventories,
    prepare,
    products,
    seedInventory,
    selections,
    stores,
    units,
    writes: () => writes,
  };
};

layer(testTracking)("Commercetools company catalog destination", (test) => {
  test.effect("provisions every declared locale on the same Store", () =>
    Effect.gen(function* () {
      const [primary] = setup.storeSetup.stores;
      const target = fixture([
        ...setup.storeSetup.stores,
        {
          ...primary,
          displayName: "Earthworks France",
          locale: CommerceLocale.make("fr-FR"),
        },
      ]);
      yield* target.prepare;
      expect(
        [...target.stores.values()].find(({ key }) => key === primary.storeKey)
      ).toMatchObject({
        languages: ["en-US", "fr-FR"],
        name: {
          "en-US": primary.displayName,
          "fr-FR": "Earthworks France",
        },
      });
    })
  );

  test.effect(
    "fails Store provisioning when an existing Store has empty channels",
    () =>
      Effect.gen(function* () {
        const target = fixture();
        target.stores.set("legacy-store", {
          distributionChannels: [],
          id: "legacy-store",
          key: "france-store",
          productSelections: [],
          supplyChannels: [],
          version: 1,
        });
        const result = yield* target.prepare.pipe(Effect.result);
        expect(result).toMatchObject({
          _tag: "Failure",
          failure: {
            failedDefinitions: ["commercetools-stores"],
          },
        });
        expect(target.stores.get("legacy-store")).toMatchObject({
          distributionChannels: [],
          supplyChannels: [],
          version: 1,
        });
        expect(target.stores.size).toBe(3);
      })
  );

  test.effect(
    "imports the starter's Store assortments, Customer Group prices and regional inventory",
    () =>
      Effect.gen(function* () {
        const target = fixture();
        validateCompanyCatalogBindings(bindings, setup.plans);
        yield* target.prepare;
        const channelStates = yield* target.channelStates;
        const trackedChannels = channelStates.map(({ journal, status }) => ({
          changes: journal?.process?.entries,
          status,
        }));
        expect(trackedChannels).toMatchObject(
          Array.from(target.channels, ([resourceId]) => ({
            changes: [
              {
                descriptorId: "commercetools-catalog-resource-change@v1",
                value: {
                  operation: "channel.create",
                  resourceId,
                  resourceVersion: 1,
                },
              },
            ],
            status: "migrated",
          }))
        );
        yield* target.apply;
        const attachment = target.products.get(
          "equipment-replacement-attachment"
        );
        expect({
          assignments: [...target.units.values()].map(
            ({ customerGroupAssignments }) => customerGroupAssignments
          ),
          prices: attachment?.variants[0]?.prices.map(
            ({ channel, customerGroup, value }) => ({
              amount: value.centAmount,
              channel: channel?.id,
              currency: value.currencyCode,
              group: customerGroup?.id,
            })
          ),
        }).toEqual({
          assignments: [
            [{ customerGroup: { id: "group-1" } }],
            [{ customerGroup: { id: "group-1" } }],
            [{ customerGroup: { id: "group-2" } }],
            [{ customerGroup: { id: "group-2" } }],
            [{ customerGroup: { id: "group-2" } }],
          ],
          prices: [
            {
              amount: 18_000,
              channel: "base-distribution",
              currency: "USD",
              group: undefined,
            },
            {
              amount: 15_000,
              channel: "channel-1",
              currency: "USD",
              group: "group-1",
            },
            {
              amount: 16_500,
              channel: "channel-1",
              currency: "USD",
              group: "group-2",
            },
            {
              amount: 16_500,
              channel: "channel-3",
              currency: "USD",
              group: "group-2",
            },
            {
              amount: 14_500,
              channel: "channel-4",
              currency: "EUR",
              group: "group-2",
            },
          ],
        });
        expect(
          [...target.selections.values()].map(({ products }) => products.length)
        ).toEqual([2, 3]);
        expect({
          inventory: target.inventories.size,
          stores: [...target.stores.values()].map(
            ({ distributionChannels }) => distributionChannels[0]?.id
          ),
          units: [...target.units.values()].map(({ stores }) => stores[0]?.key),
        }).toEqual({
          inventory: 0,
          stores: ["channel-1", "channel-3", "channel-4"],
          units: [
            "earthworks-store",
            "earthworks-store",
            "earthworks-store",
            "warehouse-store",
            "france-store",
          ],
        });
        yield* target.seedInventory;
        yield* target.apply;
        expect({
          channels: target.channels.size,
          inventories: target.inventories.size,
          prices: target.products.get("equipment-replacement-attachment")
            ?.variants[0]?.prices.length,
          stores: target.stores.size,
          units: target.units.size,
        }).toEqual({
          channels: 5,
          inventories: 10,
          prices: 5,
          stores: 3,
          units: 5,
        });
      })
  );

  test.effect(
    "only seeds market stock for variants owned by tracked Products",
    () =>
      Effect.gen(function* () {
        const target = fixture();
        const product = target.products.get("equipment-replacement-attachment");
        if (!product) {
          return yield* Effect.die("Missing fixture Product");
        }
        const { variants } = product;
        product.variants = variants.map((variant) => ({
          ...variant,
          key: "foreign-variant",
        }));
        yield* target.seedInventory.pipe(Effect.flip);
        expect(target.inventories.size).toBeGreaterThan(0);
        expect(
          [...target.inventories.values()].some(({ sku }) =>
            variants.some((variant) => variant.sku === sku)
          )
        ).toBeFalsy();
        product.variants = variants;
        yield* target.seedInventory;
        expect(target.inventories.size).toBe(10);
      })
  );
});

describe("Commercetools company catalog bindings", () => {
  it("rejects different pricing groups for one Business Unit before provisioning", () => {
    const [first, service, parts, ...otherPlans] = setup.plans;
    if (!first || !service || !parts) {
      throw new Error("Missing company plans");
    }
    expect(() => {
      validateCompanyCatalogBindings(bindings, [
        first,
        service,
        {
          ...parts,
          assignment: {
            ...parts.assignment,
            businessUnitKey: first.assignment.businessUnitKey,
          },
        },
        ...otherPlans,
      ]);
    }).toThrow("one consistent Customer Group per Business Unit");
  });
});
