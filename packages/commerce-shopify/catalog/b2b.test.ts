// @vitest-environment node
import { describe, expect, it } from "@effect/vitest";
import { provisionMigrationGroup } from "@repo/cli-core/provision-migrations";
import {
  CompanyCatalogAssignments,
  companyCatalogPlans,
} from "@repo/commerce-data/catalog/company";
import { loadCompanyCatalogSetup } from "@repo/commerce-data/catalog/files";
import { Array as EffectArray, Effect, pipe, Schema } from "effect";
import {
  DestinationError,
  MigrationDefinition,
  MigrationDefinitionId,
  MigrationDefinitionRegistry,
  MigrationStore,
  SourceIdentity,
  Tracking,
} from "migrate-sdk";
import { InMemorySource } from "migrate-sdk/sources/in-memory";
import { InMemoryMigrationStore } from "migrate-sdk/stores/in-memory";

import { CompanyCatalogBindings, makeCompanyCatalogDestination } from "./b2b";
import { makeCompanyCatalogMigrations } from "./company-migrations";

const sourceSetup = loadCompanyCatalogSetup({
  assignmentsFile: new URL(
    "../../commerce-b2b/catalog/assignments.json",
    import.meta.url
  ),
});
// This destination fixture exercises these two companies; the setup profile also includes a child Business Unit.
const setup = {
  ...sourceSetup,
  plans: sourceSetup.plans.filter(({ assignment }) =>
    ["earthworks", "warehouse"].includes(assignment.businessUnitKey)
  ),
};
const bindings = Schema.decodeUnknownSync(CompanyCatalogBindings)({
  companies: [
    { businessUnitKey: "earthworks", companyId: "gid://shopify/Company/1" },
    { businessUnitKey: "warehouse", companyId: "gid://shopify/Company/2" },
  ],
  pricingGroups: [
    {
      currency: "USD",
      marketHandle: "gold-dealers",
      marketName: "Gold dealers",
      pricingGroupKey: "gold-dealers",
    },
    {
      currency: "USD",
      marketHandle: "standard-dealers",
      marketName: "Standard dealers",
      pricingGroupKey: "standard-dealers",
    },
  ],
});
const Request = Schema.fromJsonString(
  Schema.Struct({
    query: Schema.String,
    variables: Schema.Record(Schema.String, Schema.Json),
  })
);
const Input = Schema.Record(Schema.String, Schema.Json);
const FixedPrice = Schema.Struct({
  price: Schema.Struct({ amount: Schema.String, currencyCode: Schema.String }),
  variantId: Schema.String,
});
type NativeCatalog = {
  id: string;
  title: string;
  status: string;
  priceList: { id: string; currency: string } | null;
  publication: { id: string } | null;
};
type NativeMarket = {
  id: string;
  handle: string;
  currency: string;
  locations: string[];
  catalogs: NativeCatalog[];
  status: string;
};
const string = Schema.decodeUnknownSync(Schema.String);
const connection = <A>(nodes: A[]) => ({
  nodes,
  pageInfo: { hasNextPage: false },
});
const marketResponse = (market: NativeMarket) => ({
  catalogs: connection(market.catalogs),
  conditions: {
    companyLocationsCondition: {
      applicationLevel: null,
      companyLocations: connection(market.locations.map((id) => ({ id }))),
    },
    conditionTypes: ["COMPANY_LOCATION"],
  },
  currencySettings: {
    baseCurrency: { currencyCode: market.currency },
    localCurrencies: false,
  },
  handle: market.handle,
  id: market.id,
  status: market.status,
});
const result = (name: string, value: Schema.Json) =>
  Response.json({ data: { [name]: value } });
const fixture = (
  options: {
    duplicateSku?: boolean;
    lostCatalogResponse?: boolean;
    directCatalog?: boolean;
    foreignMarket?: boolean;
  } = {}
) => {
  const markets = new Map<string, NativeMarket>();
  const prices = new Map<string, Map<string, typeof FixedPrice.Type>>();
  const operations: string[] = [];
  let lost = options.lostCatalogResponse ?? false;
  let newLocation = false;
  let rejectedPrice: string | undefined;
  const priceAttempts: string[] = [];
  if (options.foreignMarket) {
    markets.set("gid://shopify/Market/99", {
      catalogs: [
        {
          id: "foreign",
          title: "Other prices",
          status: "ACTIVE",
          publication: null,
          priceList: { id: "foreign-prices", currency: "USD" },
        },
      ],
      currency: "USD",
      handle: "other-pricing-policy",
      id: "gid://shopify/Market/99",
      locations: ["gid://shopify/CompanyLocation/1"],
      status: "ACTIVE",
    });
  }

  // oxlint-disable-next-line complexity -- The in-process native API fixture dispatches its resource routes in one place.
  const fetchApi: typeof fetch = async (_url, init) => {
    const { query, variables } = Schema.decodeUnknownSync(Request)(
      await new Response(init?.body).text()
    );
    const operation = /^\s*(?:query|mutation)\s+(?<operation>\w+)/u.exec(query)
      ?.groups?.operation;
    const mutation = (name: string, value: Schema.Json = {}) =>
      result(name, {
        ...Schema.decodeUnknownSync(Input)(value),
        userErrors: [],
      });
    if (operation === "CompanyMarkets") {
      return result("markets", {
        nodes: [...markets.values()].map(({ id, handle }) => ({ handle, id })),
        pageInfo: { endCursor: null, hasNextPage: false },
      });
    }
    if (operation === "CompanyMarket") {
      const market = markets.get(string(variables.id));
      if (!market) {
        throw new Error("Missing Market");
      }
      return result("market", marketResponse(market));
    }
    if (operation === "CompanyLocationCatalogs") {
      return result("companyLocation", {
        catalogs: connection(
          options.directCatalog ? [{ id: "foreign", status: "ACTIVE" }] : []
        ),
        id: variables.id ?? "",
      });
    }
    if (operation === "CompanyCatalogTarget") {
      const ids =
        variables.id === "gid://shopify/Company/1"
          ? [
              "gid://shopify/CompanyLocation/1",
              ...(newLocation ? ["gid://shopify/CompanyLocation/3"] : []),
            ]
          : ["gid://shopify/CompanyLocation/2"];
      return result("company", {
        id: variables.id ?? "",
        locations: connection(
          ids.map((id) => ({
            catalogs: connection(
              options.directCatalog ? [{ id: "foreign", status: "ACTIVE" }] : []
            ),
            id,
          }))
        ),
      });
    }
    if (operation === "CompanyCatalogProduct") {
      const product = setup.catalogs.b2b?.products.find(
        ({ key }) => key === variables.handle
      );
      if (!product) {
        throw new Error("Missing fixture product");
      }
      return result("product", {
        id: `product-${product.key}`,
        tags: ["catalog-seed:b2b"],
        variants: connection(
          product.variants.map((variant, index) => ({
            id: `variant-${variant.sku}`,
            sku:
              options.duplicateSku && index === 1
                ? (product.variants[0]?.sku ?? "")
                : variant.sku,
          }))
        ),
      });
    }
    operations.push(operation ?? "unknown");
    const input =
      variables.input !== undefined &&
      variables.input !== null &&
      !Array.isArray(variables.input)
        ? Schema.decodeUnknownSync(Input)(variables.input)
        : {};
    if (operation === "CompanyMarketCreate") {
      const conditions = Schema.decodeUnknownSync(
        Schema.Struct({
          companyLocationsCondition: Schema.Struct({
            companyLocationIds: Schema.Array(Schema.String),
          }),
        })
      )(input.conditions);
      const currency = Schema.decodeUnknownSync(
        Schema.Struct({ baseCurrency: Schema.String })
      )(input.currencySettings);
      const market: NativeMarket = {
        catalogs: [],
        currency: currency.baseCurrency,
        handle: string(input.handle),
        id: `gid://shopify/Market/${markets.size + 1}`,
        locations: [...conditions.companyLocationsCondition.companyLocationIds],
        status: "DRAFT",
      };
      markets.set(market.id, market);
      return mutation("marketCreate", { market: marketResponse(market) });
    }
    if (operation === "CompanyMarketUpdate") {
      const market = markets.get(string(variables.id));
      if (!market) {
        throw new Error("Missing Market");
      }
      if (input.status !== undefined) {
        market.status = string(input.status);
      }
      const changes = Schema.decodeUnknownSync(
        Schema.Struct({
          conditionsToAdd: Schema.optional(
            Schema.Struct({
              companyLocationsCondition: Schema.Struct({
                companyLocationIds: Schema.Array(Schema.String),
              }),
            })
          ),
          conditionsToDelete: Schema.optional(
            Schema.Struct({
              companyLocationsCondition: Schema.Struct({
                companyLocationIds: Schema.Array(Schema.String),
              }),
            })
          ),
        })
      )(input.conditions ?? {});
      const deleted =
        changes.conditionsToDelete?.companyLocationsCondition
          .companyLocationIds ?? [];
      market.locations = [
        ...new Set([
          ...market.locations.filter((id) => !deleted.includes(id)),
          ...(changes.conditionsToAdd?.companyLocationsCondition
            .companyLocationIds ?? []),
        ]),
      ];
      return mutation("marketUpdate", { market: { id: market.id } });
    }
    if (operation === "CompanyCatalogCreate") {
      const context = Schema.decodeUnknownSync(
        Schema.Struct({ marketIds: Schema.Array(Schema.String) })
      )(input.context);
      const market = markets.get(context.marketIds[0] ?? "");
      if (!market) {
        throw new Error("Missing Catalog Market");
      }
      const catalog: NativeCatalog = {
        id: `catalog-${market.id}`,
        priceList: null,
        publication: null,
        status: "DRAFT",
        title: string(input.title),
      };
      market.catalogs.push(catalog);
      if (lost) {
        lost = false;
        throw new Error("Response lost after creation");
      }
      return mutation("catalogCreate", { catalog });
    }
    const catalogs = [...markets.values()].flatMap((market) => market.catalogs);
    if (operation === "CompanyPriceListCreate") {
      const catalog = catalogs.find(({ id }) => id === input.catalogId);
      if (!catalog) {
        throw new Error("Missing Catalog");
      }
      catalog.priceList = {
        currency: string(input.currency),
        id: `prices-${catalog.id}`,
      };
      return mutation("priceListCreate", { priceList: catalog.priceList });
    }
    if (operation === "CompanyFixedPrices") {
      const id = string(variables.id);
      const entries =
        prices.get(id) ?? new Map<string, typeof FixedPrice.Type>();
      for (const entry of Schema.decodeUnknownSync(Schema.Array(FixedPrice))(
        variables.prices
      )) {
        priceAttempts.push(entry.variantId);
        if (entry.variantId === rejectedPrice) {
          rejectedPrice = undefined;
          return result("priceListFixedPricesAdd", {
            userErrors: [{ message: "Rejected fixture price" }],
          });
        }
        entries.set(entry.variantId, entry);
      }
      prices.set(id, entries);
      return mutation("priceListFixedPricesAdd");
    }
    if (operation === "CompanyCatalogStatus") {
      const catalog = catalogs.find(({ id }) => id === variables.id);
      if (!catalog) {
        throw new Error("Missing Catalog");
      }
      catalog.status = string(input.status);
      return mutation("catalogUpdate", { catalog: { id: catalog.id } });
    }
    throw new Error(`Unexpected Admin operation ${operation}`);
  };
  const store = InMemoryMigrationStore.layer();
  const publication = MigrationDefinition.make({
    id: "b2b-publication",
    group: "b2b",
    source: InMemorySource.make({
      identity: SourceIdentity.make({
        id: "test-product",
        schema: SourceIdentity.key("key", Schema.String),
      }),
      items: (setup.catalogs.b2b?.products ?? []).map(({ key }) => ({
        identityKey: key,
        item: key,
        version: "v1",
      })),
      sourceSchema: Schema.String,
    }),
    process: (entry) => Tracking.setRecord({ id: `product-${entry.item}` }),
    store,
    tracking: Tracking.record({
      id: "test-product",
      schema: Schema.Struct({ id: Schema.String }),
    }),
  });
  const destination = makeCompanyCatalogDestination(
    Effect.succeed({
      domain: "example.myshopify.com",
      locationId: "gid://shopify/Location/1",
      publicationId: "gid://shopify/Publication/1",
      token: "secret",
    }),
    bindings,
    "b2b",
    setup.storeSetup.key,
    fetchApi
  );
  return {
    addCompanyLocation: () => {
      newLocation = true;
    },
    apply: (plans: typeof setup.plans) =>
      Effect.gen(function* () {
        const definitions = makeCompanyCatalogMigrations({
          destination,
          group: "b2b-companies",
          readPlans: Effect.succeed(plans),
          policies: bindings.pricingGroups,
          products: publication,
          resolveBinding: (key) => {
            const binding = bindings.companies.find(
              ({ businessUnitKey }) => key === businessUnitKey
            );
            return binding
              ? Effect.succeed(binding)
              : Effect.fail(
                  new DestinationError({ message: "Missing fixture binding" })
                );
          },
          locationInput: (key) => key,
          storeSetupKey: setup.storeSetup.key,
          store,
        });
        const registry = MigrationDefinitionRegistry.make({
          definitions: [publication, ...definitions],
        });
        yield* provisionMigrationGroup(registry, "b2b-companies").pipe(
          Effect.mapError(
            (error) =>
              new DestinationError({
                message: JSON.stringify(error.failures),
              })
          )
        );
      }),
    markets,
    operations,
    prices,
    priceAttempts,
    states: (id: string) =>
      MigrationStore.pipe(
        Effect.flatMap((state) =>
          state.listItemStates(MigrationDefinitionId.make(id))
        ),
        Effect.provide(store)
      ),
    rejectPrice: (id: string) => {
      rejectedPrice = id;
    },
  };
};
const goldPlans = () =>
  companyCatalogPlans(
    Schema.decodeUnknownSync(CompanyCatalogAssignments)({
      assignments: setup.plans.map(({ assignment }) => ({
        ...assignment,
        pricingGroupKey: "gold-dealers",
      })),
    }),
    setup.storeSetup,
    setup.catalogs
  );

describe("Shopify company Market provisioning", () => {
  it.effect(
    "shares group prices through tracked Market, Catalog and Price List IDs",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        yield* source.apply(goldPlans());
        const states = yield* source.states("b2b-company-markets");
        expect(
          states.find(
            ({ sourceIdentity }) => sourceIdentity.key === "gold-dealers/USD"
          )
        ).toMatchObject({
          status: "migrated",
          journal: {
            process: {
              entries: [
                {
                  descriptorId: "shopify-admin-mutation@v1",
                  value: {
                    operation: "marketCreate",
                    resourceIds: [
                      "gid://shopify/CompanyLocation/1",
                      "gid://shopify/CompanyLocation/2",
                      "gid://shopify/Market/1",
                    ],
                  },
                },
              ],
            },
          },
        });
        yield* source.apply(goldPlans());
        yield* source.apply(goldPlans());
        const gold = [...source.markets.values()].find(
          ({ handle }) => handle === "gold-dealers"
        );
        expect(gold?.locations).toEqual([
          "gid://shopify/CompanyLocation/1",
          "gid://shopify/CompanyLocation/2",
        ]);
        expect({
          markets: source.markets.size,
          priceLists: source.prices.size,
        }).toEqual({ markets: 1, priceLists: 1 });
        expect(
          [...source.prices.values()][0]?.get("variant-ATTACH-STD")?.price
            .amount
        ).toBe("150.00");
      })
  );
  it.effect(
    "preserves the locations on an untracked Market with the declared handle",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        const market = {
          catalogs: [],
          currency: "USD",
          handle: "gold-dealers",
          id: "gid://shopify/Market/99",
          locations: ["gid://shopify/CompanyLocation/99"],
          status: "ACTIVE",
        };
        source.markets.set(market.id, market);
        yield* source.apply(goldPlans()).pipe(Effect.flip);
        expect(source.markets.get(market.id)?.locations).toEqual(
          market.locations
        );
        expect(source.operations).toEqual([]);
        expect(source.prices.size).toBe(0);
      })
  );
  it.effect("does not adopt a Catalog after an uncertain create", () =>
    Effect.gen(function* () {
      const source = fixture({ lostCatalogResponse: true });
      yield* source.apply(goldPlans()).pipe(Effect.flip);
      yield* source.apply(goldPlans()).pipe(Effect.flip);
      expect(source.prices.size).toBe(0);
    })
  );
  it.effect(
    "moves a company to another group, retires empty group membership and includes newly created locations",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        yield* source.apply(setup.plans);
        source.addCompanyLocation();
        yield* source.apply(goldPlans());
        const markets = [...source.markets.values()];
        expect(
          markets.find(({ handle }) => handle === "gold-dealers")?.locations
        ).toEqual([
          "gid://shopify/CompanyLocation/1",
          "gid://shopify/CompanyLocation/3",
          "gid://shopify/CompanyLocation/2",
        ]);
        expect(
          markets.find(({ handle }) => handle === "standard-dealers")
        ).toMatchObject({
          catalogs: [{ status: "DRAFT" }],
          locations: ["gid://shopify/CompanyLocation/2"],
          status: "DRAFT",
        });
      })
  );
  it.effect(
    "keeps active Catalogs in place when a fixed-price-only edit fails",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        yield* source.apply(setup.plans);
        const plans = setup.plans.map((plan) => {
          if (plan.assignment.pricingGroupKey !== "gold-dealers") {
            return plan;
          }
          return {
            ...plan,
            priceList: {
              ...plan.priceList,
              prices: pipe(
                plan.priceList.prices,
                EffectArray.map((price) =>
                  price.sku === "ATTACH-STD"
                    ? { ...price, centAmount: price.centAmount + 100 }
                    : price
                )
              ),
            },
          };
        });
        const before = source.priceAttempts.length;
        source.rejectPrice("variant-ATTACH-STD");
        yield* source.apply(plans).pipe(Effect.flip);
        expect(
          [...source.markets.values()].flatMap(({ catalogs }) =>
            catalogs.map(({ status }) => status)
          )
        ).toEqual(["ACTIVE", "ACTIVE"]);
        expect(source.priceAttempts.slice(before)).toEqual([
          "variant-ATTACH-STD",
        ]);
        yield* source.apply(plans);
      })
  );

  it.effect(
    "keeps both pricing Catalogs draft during a failed move and retries one fixed price",
    () =>
      Effect.gen(function* () {
        const source = fixture();
        yield* source.apply(setup.plans);
        source.rejectPrice("variant-ATTACH-STD");
        yield* source.apply(goldPlans()).pipe(Effect.flip);
        expect(
          [...source.markets.values()].flatMap(({ catalogs }) =>
            catalogs.map(({ status }) => status)
          )
        ).toEqual(["DRAFT", "DRAFT"]);
        const before = source.priceAttempts.length;
        yield* source.apply(goldPlans());
        expect(source.priceAttempts.slice(before)).toEqual([
          "variant-ATTACH-STD",
        ]);
        expect(
          [...source.markets.values()].find(
            ({ handle }) => handle === "gold-dealers"
          )?.catalogs[0]?.status
        ).toBe("ACTIVE");
      })
  );

  it.effect(
    "keeps Markets independent of duplicate SKUs and rejects foreign Catalogs before writing",
    () =>
      Effect.gen(function* () {
        const duplicate = fixture({ duplicateSku: true });
        const direct = fixture({ directCatalog: true });
        const foreign = fixture({ foreignMarket: true });
        expect(
          (yield* duplicate.apply(setup.plans).pipe(Effect.result))._tag
        ).toBe("Failure");
        expect(
          (yield* direct.apply(setup.plans).pipe(Effect.result))._tag
        ).toBe("Failure");
        expect(
          (yield* foreign.apply(setup.plans).pipe(Effect.result))._tag
        ).toBe("Failure");
        expect(duplicate.operations).toContain("CompanyMarketCreate");
        expect([direct.operations, foreign.operations]).toEqual([[], []]);
      })
  );
});
