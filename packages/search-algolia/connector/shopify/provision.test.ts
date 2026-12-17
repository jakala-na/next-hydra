import { ingestionClient } from "@algolia/ingestion";
import type { Task } from "@algolia/ingestion";
// @vitest-environment node
import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import { ConfigProvider, Effect, Redacted, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AlgoliaAdministration } from "../../cli/provisioning/administration";
import { createShopifyCommerceSearch } from "../../cli/shopify";
import type { ShopifySearchClient } from "../../cli/shopify";
import { createAlgoliaIndexGraph } from "../../index-graph";
import { ShopifyTaskInput } from "./task-input";

const api = {
  createDestination: vi.fn<ShopifySearchClient["createDestination"]>(),
  customPost: vi.fn<ShopifySearchClient["customPost"]>(),
  createTransformation: vi.fn<ShopifySearchClient["createTransformation"]>(),
  getRun: vi.fn<ShopifySearchClient["getRun"]>(),
  listAuthentications: vi.fn<ShopifySearchClient["listAuthentications"]>(),
  listDestinations: vi.fn<ShopifySearchClient["listDestinations"]>(),
  listEvents: vi.fn<ShopifySearchClient["listEvents"]>(),
  listSources: vi.fn<ShopifySearchClient["listSources"]>(),
  listTasks: vi.fn<ShopifySearchClient["listTasks"]>(),
  listTransformations: vi.fn<ShopifySearchClient["listTransformations"]>(),
  customPut: vi.fn<ShopifySearchClient["customPut"]>(),
  runTask: vi.fn<ShopifySearchClient["runTask"]>(),
  updateDestination: vi.fn<ShopifySearchClient["updateDestination"]>(),
  updateTransformation: vi.fn<ShopifySearchClient["updateTransformation"]>(),
};

const storefronts = [
  { currency: "USD", isDefault: true, locale: "en-US", storeKey: "public" },
];
const provider = Effect.succeed(
  ConfigProvider.fromUnknown({
    ALGOLIA_ADMIN_API_KEY: "private",
    ALGOLIA_APPLICATION_ID: "application",
    ALGOLIA_REGION: "us",
  })
);
const timestamps = {
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
};
const pagination = { itemsPerPage: 100, nbItems: 1, nbPages: 1, page: 1 };
const run = {
  appID: "application",
  createdAt: timestamps.createdAt,
  runID: "initial-run",
  taskID: "owned-task",
  type: "reindex" as const,
};
const nativeTask = {
  ...timestamps,
  destinationID: "app-destination",
  enabled: true,
  input: {
    b2bCatalogs: null,
    markets: [
      {
        id: "market-us",
        name: "United States",
        baseCurrency: "USD",
        countries: ["US"],
        countryCurrencyMapping: { US: "USD" },
        indexName: "shopify_products",
        isMainIndex: true,
        locale: "en",
      },
      {
        id: "market-europe",
        name: "Europe",
        baseCurrency: "EUR",
        countries: ["FR"],
        countryCurrencyMapping: { FR: "EUR" },
        indexName: "shopify_products_europe_en",
        isMainIndex: false,
        locale: "en",
      },
    ],
    metafields: null,
  },
  sourceID: "shop-source",
  subscriptionAction: "save" as const,
  taskID: "app-task",
};
// Decode the live wire payload through the real SDK transport: its current
// TaskInput declaration still describes the obsolete singular market format.
const taskResponse = async (
  tasks: readonly (Omit<Task, "input"> & { readonly input: unknown })[]
) =>
  await ingestionClient("application", "private", "us", {
    requester: {
      // oxlint-disable-next-line eslint/require-await -- Deterministic asynchronous SDK transport fixture.
      send: async () => ({
        status: 200,
        isTimedOut: false,
        content: JSON.stringify({ pagination, tasks }),
      }),
    },
  }).listTasks({ itemsPerPage: 100, page: 1 });

const configureIndex = vi.fn<
  AlgoliaAdministration["Service"]["configureIndex"]
>(() => Effect.void);
const configureSecrets = vi.fn<
  AlgoliaAdministration["Service"]["configureAlgoliaTransformationSecrets"]
>(() => Effect.succeed("configuration-authentication"));
const categorySnapshot = (locales: readonly string[]) =>
  Effect.succeed(
    new Map(
      locales.map(
        (locale) =>
          [
            locale,
            [{ id: "42", key: "outdoor-packs", label: "Outdoor packs" }],
          ] as const
      )
    )
  );
const loadCategories = vi.fn<typeof categorySnapshot>(categorySnapshot);
const decodeCategories = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      categories: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          key: Schema.String,
          label: Schema.String,
        })
      ),
    })
  )
);
const unsupported = () =>
  Effect.die(new Error("Unexpected commercetools operation"));
const administration = AlgoliaAdministration.layerFrom({
  configureAlgoliaDestinationAuthentication: () => Effect.succeed("write-auth"),
  configureAlgoliaTransformationSecrets: configureSecrets,
  configureCommercetoolsAuthentication: unsupported,
  configureCommercetoolsConnector: unsupported,
  configureConnectorKey: () => Effect.succeed(Redacted.make("write-key")),
  configureContentKey: unsupported,
  configureIndex,
  configureQuerySuggestions: unsupported,
  configureSearchKey: unsupported,
  findCommercetoolsAuthentication: unsupported,
});
const resolveMarket = vi.fn<
  () => Effect.Effect<{
    baseCurrency: string;
    id: string;
    isMainIndex: boolean;
    locale: string;
    name: string;
  }>
>(() =>
  Effect.succeed({
    baseCurrency: "USD",
    id: "106619273523",
    isMainIndex: true,
    locale: "en",
    name: "United States",
  })
);
const indexedProducts = vi.fn<() => Promise<{ hits: readonly unknown[] }>>();
const loadProductCollectionKeys = vi.fn<
  (
    ids: readonly string[]
  ) => Effect.Effect<ReadonlyMap<string, readonly string[]>>
>(() => Effect.succeed(new Map()));
const prepare = (
  priceGroups?: readonly {
    key: string;
    storeKey: string;
    locale: string;
    currency: string;
    companyLocationIds: readonly string[];
  }[]
) =>
  createShopifyCommerceSearch(
    {
      create: () =>
        Effect.succeed({
          contexts: [
            {
              ...storefronts[0],
              storeKey: "public",
              locale: "en-US",
              currency: "USD",
              country: "US",
              language: "EN",
            },
          ],
          domain: "demo.myshopify.com",
          loadCategories,
          loadProductCollectionKeys,
          priceGroups,
          resolveMarket,
          shopCurrency: "USD",
        }),
      storefronts,
    },
    () => api,
    () => ({
      searchSingleIndex: indexedProducts,
    })
  ).prepare(provider);

describe("managed Shopify source provisioning", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    loadCategories.mockImplementation(categorySnapshot);
    indexedProducts.mockResolvedValue({ hits: [] });
    loadProductCollectionKeys.mockReturnValue(Effect.succeed(new Map()));
    configureSecrets.mockReturnValue(
      Effect.succeed("configuration-authentication")
    );
    configureIndex.mockReturnValue(Effect.void);
    api.listSources.mockResolvedValue({
      pagination,
      sources: [
        {
          ...timestamps,
          input: { shopURL: "https://demo.myshopify.com" },
          name: "Shopify",
          sourceID: "shop-source",
          type: "shopify",
        },
      ],
    });
    api.listTasks.mockImplementation(
      async () =>
        await taskResponse([
          nativeTask,
          {
            ...nativeTask,
            taskID: "app-full-sync-task",
            subscriptionAction: "replace",
          },
        ])
    );
    api.listDestinations.mockResolvedValue({
      destinations: [
        {
          ...timestamps,
          destinationID: "app-destination",
          input: { indexName: "shopify_products", recordType: "product" },
          name: "Shopify app Products",
          type: "search",
        },
      ],
      pagination,
    });
    api.listTransformations.mockResolvedValue({
      pagination,
      transformations: [],
    });
    api.createDestination.mockResolvedValue({
      createdAt: timestamps.createdAt,
      destinationID: "owned-destination",
      name: "owned",
    });
    api.createTransformation.mockResolvedValue({
      createdAt: timestamps.createdAt,
      transformationID: "owned-transform",
    });
    api.customPost.mockResolvedValue({
      createdAt: timestamps.createdAt,
      taskID: "owned-task",
    });
    api.runTask.mockResolvedValue({
      createdAt: timestamps.createdAt,
      runID: "initial-run",
    });
    api.getRun.mockResolvedValue({
      ...run,
      outcome: "success",
      status: "finished",
    });
  });

  it.each([
    {
      label: "an empty index",
      hits: [],
      sampledProducts: 0,
      mismatchedProducts: 0,
      warning: "No public products found",
    },
    {
      label: "missing Shopify membership",
      hits: [
        { productCard: { id: "gid://shopify/Product/101" }, categories: [] },
      ],
      sampledProducts: 1,
      mismatchedProducts: 1,
      warning: "enable Algolia on Collection pages",
    },
  ])(
    "reports $label to the CLI and hosting bridge",
    async ({ hits, sampledProducts, mismatchedProducts, warning }) => {
      const id = "gid://shopify/Product/101";
      indexedProducts.mockResolvedValue({ hits });
      loadProductCollectionKeys.mockReturnValue(
        Effect.succeed(new Map([[id, ["outdoor-packs"]]]))
      );
      vi.stubEnv("WORKSPACE_VERCEL_BRIDGE", "stdio-v1");
      const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
      const log = vi.spyOn(console, "log").mockReturnValue(undefined);
      try {
        const prepared = await Effect.runPromise(prepare());
        const graph = await Effect.runPromise(
          createAlgoliaIndexGraph(
            "demo",
            ["en-US"],
            createCanonicalContentSearchProjection("content"),
            storefronts,
            prepared.indexScope
          )
        );
        await Effect.runPromise(
          prepared.provision(graph).pipe(Effect.provide(administration))
        );
        const indexName = "demo--products--public--en-US";
        expect(indexedProducts).toHaveBeenCalledWith({
          indexName,
          searchParams: {
            attributesToRetrieve: ["productCard.id", "categories"],
            filters: "priceAudienceIds:public",
            hitsPerPage: 20,
          },
        });
        expect(loadProductCollectionKeys.mock.calls).toEqual(
          hits.length ? [[[id]]] : []
        );
        expect(warn.mock.calls.flat().join(" ")).toContain(warning);
        const verification = {
          index: indexName,
          sampledProducts,
          mismatchedProducts,
        };
        expect(log).toHaveBeenCalledWith(
          `workspace-search-verification-v1 ${JSON.stringify(verification)}`
        );
      } finally {
        warn.mockRestore();
        log.mockRestore();
        vi.unstubAllEnvs();
      }
    }
  );

  it("builds an independently owned domain index and subscribed task without replacing the app's resources", async () => {
    const prepared = await Effect.runPromise(prepare());
    const graph = await Effect.runPromise(
      createAlgoliaIndexGraph(
        "demo",
        ["en-US"],
        createCanonicalContentSearchProjection("content"),
        storefronts,
        prepared.indexScope
      )
    );
    const receipt = await Effect.runPromise(
      prepared.provision(graph).pipe(Effect.provide(administration))
    );
    expect({
      configuredIndices: configureIndex.mock.calls.length,
      categoryLocales: loadCategories.mock.calls,
      connectors: receipt.connectors,
      destinationUpdates: api.updateDestination.mock.calls.length,
      runs: api.runTask.mock.calls,
      taskReplacements: api.customPut.mock.calls.length,
    }).toEqual({
      configuredIndices: 3,
      categoryLocales: [[["en-US"]]],
      connectors: 1,
      destinationUpdates: 0,
      runs: [[{ taskID: "owned-task" }]],
      taskReplacements: 0,
    });
    expect(api.createDestination.mock.calls).toMatchObject([
      [
        {
          authenticationID: "write-auth",
          input: {
            indexName: "demo--products--public--en-US",
            recordType: "product",
          },
        },
      ],
    ]);
    expect(api.customPost.mock.calls).toMatchObject([
      [
        {
          path: "2/tasks",
          body: {
            destinationID: "owned-destination",
            input: {
              b2bCatalogs: null,
              markets: [
                {
                  ...nativeTask.input.markets[0],
                  indexName: "demo--products--public--en-US",
                },
              ],
            },
            sourceID: "shop-source",
            subscriptionAction: "save",
          },
        },
      ],
    ]);
    expect({
      secrets: configureSecrets.mock.calls.map(([configuration]) => ({
        name: configuration.name,
        categories: decodeCategories(configuration.values.CONFIGURATION ?? "")
          .categories,
      })),
      transformations: api.createTransformation.mock.calls,
      distinct: configureIndex.mock.calls.map(
        ([configuration]) => configuration.settings.distinct
      ),
      facets: [
        "price",
        "filterOnly(priceAudienceIds)",
        "searchable(attributeFacets.color)",
        "categoryLabels",
      ].map((facet) =>
        configureIndex.mock.calls[0]?.[0].settings.attributesForFaceting?.includes(
          facet
        )
      ),
    }).toMatchObject({
      secrets: [
        {
          name: "Commerce search / demo--products--public--en-US configuration",
          categories: [
            { id: "42", key: "outdoor-packs", label: "Outdoor packs" },
          ],
        },
      ],
      transformations: [
        [{ authenticationIDs: ["configuration-authentication"] }],
      ],
      distinct: [false, false, false],
      facets: [true, true, true, true],
    });
  });

  it("provisions a product index when the managed task response omits input", async () => {
    api.listTasks.mockReturnValueOnce(
      taskResponse([{ ...nativeTask, input: undefined }])
    );
    const prepared = await Effect.runPromise(prepare());
    const graph = await Effect.runPromise(
      createAlgoliaIndexGraph(
        "demo",
        ["en-US"],
        createCanonicalContentSearchProjection("content"),
        storefronts,
        prepared.indexScope
      )
    );
    const receipt = await Effect.runPromise(
      prepared.provision(graph).pipe(Effect.provide(administration))
    );

    expect(receipt.connectors).toBe(1);
    expect(resolveMarket).toHaveBeenCalledOnce();
    expect(api.customPost.mock.calls[0]?.[0]).toMatchObject({
      body: {
        sourceID: "shop-source",
        subscriptionAction: "save",
        input: {
          markets: [
            {
              id: "106619273523",
              name: "United States",
              baseCurrency: "USD",
              countries: ["US"],
              countryCurrencyMapping: { US: "USD" },
              indexName: "demo--products--public--en-US",
              isMainIndex: true,
              locale: "en",
            },
          ],
        },
      },
    });
    const input = Schema.decodeUnknownSync(ShopifyTaskInput)(
      api.customPost.mock.calls[0]?.[0].body?.input
    );
    expect(input.metafields).toContainEqual({
      key: "productType",
      namespace: "commerce",
      type: "string",
    });
    expect(api.customPut).not.toHaveBeenCalled();
  });

  it("rejects a missing market binding before writing resources", async () => {
    api.listTasks.mockResolvedValue({ pagination, tasks: [] });
    const prepared = await Effect.runPromise(prepare());
    const graph = await Effect.runPromise(
      createAlgoliaIndexGraph(
        undefined,
        ["en-US"],
        createCanonicalContentSearchProjection("content"),
        storefronts,
        prepared.indexScope
      )
    );
    const error = await Effect.runPromise(
      prepared
        .provision(graph)
        .pipe(Effect.provide(administration), Effect.flip)
    );
    expect(String(error.cause)).toContain(
      "Enable exactly one product-level Products task"
    );
    expect(configureIndex).not.toHaveBeenCalled();
    expect(api.createDestination).not.toHaveBeenCalled();
  });

  it("reports an unsuccessful initial import instead of claiming provisioning completed", async () => {
    api.getRun.mockResolvedValue({
      ...run,
      outcome: "failure",
      reason: "transformation rejected input",
      status: "finished",
    });
    api.listEvents.mockResolvedValue({
      events: [
        {
          eventID: "event",
          runID: "initial-run",
          batchSize: 1,
          publishedAt: timestamps.createdAt,
          status: "failed",
          type: "transform",
        },
      ],
      pagination,
      window: {
        endDate: timestamps.updatedAt,
        startDate: timestamps.createdAt,
      },
    });
    const prepared = await Effect.runPromise(prepare());
    const graph = await Effect.runPromise(
      createAlgoliaIndexGraph(
        undefined,
        ["en-US"],
        createCanonicalContentSearchProjection("content"),
        storefronts,
        prepared.indexScope
      )
    );
    const error = await Effect.runPromise(
      prepared
        .provision(graph)
        .pipe(Effect.provide(administration), Effect.flip)
    );
    expect(String(error.cause)).toContain("transformation rejected input");
  });

  it("keeps three indices for hundreds of companies in shared pricing groups and reconciles fanout with full replacements", async () => {
    const prepared = await Effect.runPromise(
      prepare([
        {
          companyLocationIds: Array.from(
            { length: 600 },
            (_, i) => `gid://shopify/CompanyLocation/${i + 1}`
          ),
          currency: "USD",
          key: "gold",
          locale: "en-US",
          storeKey: "public",
        },
        {
          companyLocationIds: ["gid://shopify/CompanyLocation/999"],
          currency: "USD",
          key: "standard",
          locale: "en-US",
          storeKey: "public",
        },
      ])
    );
    const graph = await Effect.runPromise(
      createAlgoliaIndexGraph(
        "demo",
        ["en-US"],
        createCanonicalContentSearchProjection("content"),
        storefronts,
        "store-locale"
      )
    );
    const receipt = await Effect.runPromise(
      prepared.provision(graph).pipe(Effect.provide(administration))
    );
    expect(receipt.connectors).toBe(1);
    expect(configureIndex).toHaveBeenCalledTimes(3);
    expect(api.customPost.mock.calls[0]?.[0]).toMatchObject({
      body: { action: "replace", cron: "0 2 * * *" },
    });
    const ascending = configureIndex.mock.calls.find(
      ([configuration]) =>
        configuration.indexName ===
        "demo--products--public--en-US--USD--price-asc"
    );
    expect(ascending?.[0].settings.ranking).toContain("asc(price)");
    const input = Schema.decodeUnknownSync(ShopifyTaskInput)(
      api.customPost.mock.calls[0]?.[0].body?.input
    );
    const { metafields } = input;
    expect(metafields).toEqual(
      expect.arrayContaining([
        { key: "productType", namespace: "commerce", type: "string" },
        { key: "relatedProducts", namespace: "commerce", type: "string" },
      ])
    );
  });
});
