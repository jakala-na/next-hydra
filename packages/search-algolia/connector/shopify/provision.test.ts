// @vitest-environment node
import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import { ConfigProvider, Effect, Redacted } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AlgoliaAdministration } from "../../cli/provisioning/administration";
import { createShopifyCommerceSearch } from "../../cli/shopify";
import type { ShopifySearchClient } from "../../cli/shopify";
import { createAlgoliaIndexGraph } from "../../index-graph";

const api = {
  listAuthentications: vi.fn<ShopifySearchClient["listAuthentications"]>(),
  createDestination: vi.fn<ShopifySearchClient["createDestination"]>(),
  createTask: vi.fn<ShopifySearchClient["createTask"]>(),
  createTransformation: vi.fn<ShopifySearchClient["createTransformation"]>(),
  getRun: vi.fn<ShopifySearchClient["getRun"]>(),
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
const pagination = { nbPages: 1, nbItems: 1, page: 1, itemsPerPage: 100 };
const run = {
  runID: "initial-run",
  appID: "application",
  taskID: "owned-task",
  type: "reindex" as const,
  createdAt: timestamps.createdAt,
};
const nativeTask = {
  ...timestamps,
  destinationID: "app-destination",
  enabled: true,
  input: {
    market: { countries: ["US"], currencies: ["USD"], locales: ["en"] },
    metafields: [{ namespace: "commerce", key: "capacity", value: "number" }],
  },
  sourceID: "shop-source",
  subscriptionAction: "save" as const,
  taskID: "app-task",
};
const configureIndex = vi.fn<
  AlgoliaAdministration["Service"]["configureIndex"]
>(() => Effect.void);
const unsupported = () =>
  Effect.die(new Error("Unexpected commercetools operation"));
const administration = AlgoliaAdministration.layerFrom({
  configureAlgoliaDestinationAuthentication: () => Effect.succeed("write-auth"),
  configureAlgoliaTransformationSecrets: unsupported,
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
          priceGroups,
          domain: "demo.myshopify.com",
          shopCurrency: "USD",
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
        }),
      storefronts,
    },
    () => api
  ).prepare(provider);

describe("managed Shopify source provisioning", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    configureIndex.mockReturnValue(Effect.void);
    api.listSources.mockResolvedValue({
      pagination,
      sources: [
        {
          ...timestamps,
          name: "Shopify",
          sourceID: "shop-source",
          type: "shopify",
          input: { shopURL: "https://demo.myshopify.com" },
        },
      ],
    });
    api.listTasks.mockResolvedValue({ pagination, tasks: [nativeTask] });
    api.listDestinations.mockResolvedValue({
      destinations: [
        {
          ...timestamps,
          type: "search",
          destinationID: "app-destination",
          input: { indexName: "shopify_products", recordType: "variant" },
          name: "Shopify app Products",
        },
      ],
      pagination,
    });
    api.listTransformations.mockResolvedValue({
      pagination,
      transformations: [],
    });
    api.createDestination.mockResolvedValue({
      destinationID: "owned-destination",
      name: "owned",
      createdAt: timestamps.createdAt,
    });
    api.createTransformation.mockResolvedValue({
      transformationID: "owned-transform",
      createdAt: timestamps.createdAt,
    });
    api.createTask.mockResolvedValue({
      taskID: "owned-task",
      createdAt: timestamps.createdAt,
    });
    api.runTask.mockResolvedValue({
      runID: "initial-run",
      createdAt: timestamps.createdAt,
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
      connectors: receipt.connectors,
      runs: api.runTask.mock.calls,
      destinationUpdates: api.updateDestination.mock.calls.length,
      taskReplacements: api.replaceTask.mock.calls.length,
      configuredIndices: configureIndex.mock.calls.length,
    }).toEqual({
      connectors: 1,
      runs: [[{ taskID: "owned-task" }]],
      destinationUpdates: 0,
      taskReplacements: 0,
      configuredIndices: 3,
    });
    expect(api.createDestination).toHaveBeenCalledWith(
      expect.objectContaining({
        authenticationID: "write-auth",
        input: {
          indexName: "demo--products--public--en-US",
          recordType: "variant",
        },
      })
    );
    expect(api.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        destinationID: "owned-destination",
        input: expect.objectContaining({
          market: nativeTask.input.market,
          metafields: expect.arrayContaining(nativeTask.input.metafields),
        }),
        sourceID: "shop-source",
        subscriptionAction: "save",
      })
    );

    expect(configureIndex).toHaveBeenCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          attributesForFaceting: expect.arrayContaining(["productCard.id"]),
        }),
      })
    );
    expect(api.createTransformation).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          code: expect.stringContaining("projectShopifyRecord"),
        }),
      })
    );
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
      "Enable exactly one variant-level Products task"
    );
    expect(configureIndex).not.toHaveBeenCalled();
    expect(api.createDestination).not.toHaveBeenCalled();
  });

  it("rejects product-level indexing before writing resources so attribute combinations cannot match different variants", async () => {
    api.listDestinations.mockResolvedValue({
      destinations: [
        {
          ...timestamps,
          destinationID: "app-destination",
          name: "Shopify app Products",
          type: "search",
          input: { indexName: "shopify_products", recordType: "product" },
        },
      ],
      pagination,
    });
    const prepared = await Effect.runPromise(prepare());
    const graph = await Effect.runPromise(
      createAlgoliaIndexGraph(
        "demo",
        ["en-US"],
        createCanonicalContentSearchProjection("content"),
        storefronts,
        "store-locale"
      )
    );
    const error = await Effect.runPromise(
      prepared
        .provision(graph)
        .pipe(Effect.provide(administration), Effect.flip)
    );
    expect(String(error.cause)).toContain("variant-level Products task");
    expect(configureIndex).not.toHaveBeenCalled();
  });

  it("reports an unsuccessful initial import instead of claiming provisioning completed", async () => {
    api.getRun.mockResolvedValue({
      ...run,
      outcome: "failure",
      reason: "transformation rejected input",
      status: "finished",
    });
    api.listEvents.mockResolvedValue({
      pagination,
      window: {
        startDate: timestamps.createdAt,
        endDate: timestamps.updatedAt,
      },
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
          key: "gold",
          currency: "USD",
          locale: "en-US",
          storeKey: "public",
          companyLocationIds: Array.from(
            { length: 600 },
            (_, i) => `gid://shopify/CompanyLocation/${i + 1}`
          ),
        },
        {
          key: "standard",
          currency: "USD",
          locale: "en-US",
          storeKey: "public",
          companyLocationIds: ["gid://shopify/CompanyLocation/999"],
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
    expect(api.createTask.mock.calls[0]?.[0]).not.toHaveProperty(
      "subscriptionAction"
    );
    expect(configureIndex).toHaveBeenCalledWith(
      expect.objectContaining({
        indexName: "demo--products--public--en-US--USD--price-asc",
        settings: expect.objectContaining({
          attributesForFaceting: expect.arrayContaining([
            "price",
            "searchable(attributeFacets.color)",
          ]),
          ranking: expect.arrayContaining(["asc(price)"]),
        }),
      })
    );
    expect(api.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          metafields: expect.arrayContaining([
            { key: "productType", namespace: "commerce", value: "string" },
            { key: "relatedProducts", namespace: "commerce", value: "json" },
          ]),
        }),
      })
    );
  });
});
