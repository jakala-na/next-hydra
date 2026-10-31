// @vitest-environment node
import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import { ConfigProvider, Effect, Redacted } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AlgoliaAdministration } from "../../cli/provisioning/administration";
import { createShopifyCommerceSearch } from "../../cli/shopify";
import { createAlgoliaIndexGraph } from "../../index-graph";

const api = vi.hoisted(() => ({
  createDestination: vi.fn(),
  createTask: vi.fn(),
  createTransformation: vi.fn(),
  getRun: vi.fn(),
  listDestinations: vi.fn(),
  listEvents: vi.fn(),
  listSources: vi.fn(),
  listTasks: vi.fn(),
  listTransformations: vi.fn(),
  replaceTask: vi.fn(),
  runTask: vi.fn(),
  updateDestination: vi.fn(),
  updateTransformation: vi.fn(),
}));
vi.mock("@algolia/ingestion", () => ({ ingestionClient: () => api }));

const storefronts = [
  { storeKey: "public", locale: "en-US", currency: "USD", isDefault: true },
];
const provider = Effect.succeed(
  ConfigProvider.fromUnknown({
    ALGOLIA_APPLICATION_ID: "application",
    ALGOLIA_ADMIN_API_KEY: "private",
    ALGOLIA_REGION: "us",
  })
);
const pagination = { nbPages: 1 };
const nativeTask = {
  enabled: true,
  sourceID: "shop-source",
  subscriptionAction: "save",
  destinationID: "app-destination",
  taskID: "app-task",
  input: {
    metafields: [{ namespace: "commerce", key: "capacity", value: "number" }],
    market: { countries: ["US"], currencies: ["USD"], locales: ["en"] },
  },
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
const prepare = () =>
  createShopifyCommerceSearch({
    storefronts,
    create: () =>
      Effect.succeed({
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
  }).prepare(provider);

beforeEach(() => {
  vi.resetAllMocks();
  configureIndex.mockImplementation(() => Effect.void);
  api.listSources.mockResolvedValue({
    sources: [
      {
        sourceID: "shop-source",
        type: "shopify",
        input: { shopURL: "https://demo.myshopify.com" },
      },
    ],
    pagination,
  });
  api.listTasks.mockResolvedValue({ tasks: [nativeTask], pagination });
  api.listDestinations.mockResolvedValue({
    destinations: [
      {
        destinationID: "app-destination",
        name: "Shopify app Products",
        input: { indexName: "shopify_products", recordType: "variant" },
      },
    ],
    pagination,
  });
  api.listTransformations.mockResolvedValue({
    transformations: [],
    pagination,
  });
  api.createDestination.mockResolvedValue({
    destinationID: "owned-destination",
  });
  api.createTransformation.mockResolvedValue({
    transformationID: "owned-transform",
  });
  api.createTask.mockResolvedValue({ taskID: "owned-task" });
  api.runTask.mockResolvedValue({ runID: "initial-run" });
  api.getRun.mockResolvedValue({ status: "finished", outcome: "success" });
});

describe("managed Shopify source provisioning", () => {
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
    expect(receipt.connectors).toBe(1);
    expect(api.createDestination).toHaveBeenCalledWith(
      expect.objectContaining({
        input: {
          indexName: "demo--products--public--en-US",
          recordType: "variant",
        },
        authenticationID: "write-auth",
      })
    );
    expect(api.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceID: "shop-source",
        destinationID: "owned-destination",
        subscriptionAction: "save",
        input: nativeTask.input,
      })
    );
    expect(api.runTask).toHaveBeenCalledWith({ taskID: "owned-task" });
    expect(api.updateDestination).not.toHaveBeenCalled();
    expect(api.replaceTask).not.toHaveBeenCalled();
    expect(configureIndex).toHaveBeenCalledTimes(3);
    expect(configureIndex).toHaveBeenCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          attributesForFaceting: expect.arrayContaining(["productCard.id"]),
        }),
      })
    );
    expect(api.createTransformation.mock.calls[0]?.[0].input.code).toContain(
      "projectShopifyRecord"
    );
  });

  it("rejects a missing market binding before writing resources", async () => {
    api.listTasks.mockResolvedValue({ tasks: [], pagination });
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
    expect(String(error.cause)).toContain("Enable exactly one Products task");
    expect(configureIndex).not.toHaveBeenCalled();
    expect(api.createDestination).not.toHaveBeenCalled();
  });

  it("reports an unsuccessful initial import instead of claiming provisioning completed", async () => {
    api.getRun.mockResolvedValue({
      status: "finished",
      outcome: "failure",
      reason: "transformation rejected input",
    });
    api.listEvents.mockResolvedValue({
      events: [{ type: "transform", status: "failed" }],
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
});
