// @vitest-environment node
import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import { ConfigProvider, Effect, Redacted, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AlgoliaAdministration } from "../../cli/provisioning/administration";
import { createShopifyCommerceSearch } from "../../cli/shopify";
import type { ShopifySearchClient } from "../../cli/shopify";
import { createAlgoliaIndexGraph } from "../../index-graph";

const api = {
  createDestination: vi.fn<ShopifySearchClient["createDestination"]>(),
  createTask: vi.fn<ShopifySearchClient["createTask"]>(),
  createTransformation: vi.fn<ShopifySearchClient["createTransformation"]>(),
  getRun: vi.fn<ShopifySearchClient["getRun"]>(),
  listAuthentications: vi.fn<ShopifySearchClient["listAuthentications"]>(),
  listDestinations: vi.fn<ShopifySearchClient["listDestinations"]>(),
  listEvents: vi.fn<ShopifySearchClient["listEvents"]>(),
  listSources: vi.fn<ShopifySearchClient["listSources"]>(),
  listTasks: vi.fn<ShopifySearchClient["listTasks"]>(),
  listTransformations: vi.fn<ShopifySearchClient["listTransformations"]>(),
  replaceTask: vi.fn<ShopifySearchClient["replaceTask"]>(),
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
    market: { countries: ["US"], currencies: ["USD"], locales: ["en"] },
    metafields: [{ key: "capacity", namespace: "commerce", value: "number" }],
  },
  sourceID: "shop-source",
  subscriptionAction: "save" as const,
  taskID: "app-task",
};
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
          priceGroups,
          shopCurrency: "USD",
        }),
      storefronts,
    },
    () => api
  ).prepare(provider);

describe("managed Shopify source provisioning", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    loadCategories.mockImplementation(categorySnapshot);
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
    api.listTasks.mockResolvedValue({ pagination, tasks: [nativeTask] });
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
    api.createTask.mockResolvedValue({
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
      taskReplacements: api.replaceTask.mock.calls.length,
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
    expect(api.createTask.mock.calls).toMatchObject([
      [
        {
          destinationID: "owned-destination",
          input: { market: nativeTask.input.market },
          sourceID: "shop-source",
          subscriptionAction: "save",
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
    expect(api.createTask.mock.calls[0]?.[0]).toMatchObject({
      action: "replace",
      cron: "0 2 * * *",
    });
    const ascending = configureIndex.mock.calls.find(
      ([configuration]) =>
        configuration.indexName ===
        "demo--products--public--en-US--USD--price-asc"
    );
    expect(ascending?.[0].settings.ranking).toContain("asc(price)");
    const input = api.createTask.mock.calls[0]?.[0].input;
    const metafields =
      input && "metafields" in input ? input.metafields : undefined;
    expect(metafields).toEqual(
      expect.arrayContaining([
        { key: "productType", namespace: "commerce", value: "string" },
        { key: "relatedProducts", namespace: "commerce", value: "json" },
      ])
    );
  });
});
