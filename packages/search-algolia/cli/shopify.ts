import { ingestionClient } from "@algolia/ingestion";
import type { IngestionClient } from "@algolia/ingestion";
/* oxlint-disable unicorn/no-array-method-this-argument -- Effect.forEach takes an iterable and callback, not an Array thisArg. */
import { productModel } from "@repo/commerce-core/catalog/product-model";
import {
  productAttributeFacets,
  productSearchFacets,
} from "@repo/search/product-attribute-discovery";
import {
  Config,
  ConfigProvider,
  Console,
  Effect,
  Layer,
  Redacted,
  Schema,
} from "effect";

import { shopifyProductIndexScope } from "../connector/shopify/product-provider";
import {
  ShopifyTaskInput,
  ShopifyTaskResponse,
} from "../connector/shopify/task-input";
import type { ShopifySearchContext } from "../connector/shopify/transform";
import { shopifyTransformationSource } from "../connector/shopify/transformation-source";
import type { AlgoliaIndexGraph, StoreConfiguration } from "../index-graph";
import { AlgoliaAdministration } from "./provisioning/administration";
import { algoliaIngestionResourceCatalog } from "./provisioning/administration-ingestion-catalog-live";
import {
  namedResource,
  operationError,
  tryClient,
} from "./provisioning/administration-live-shared";
import { AlgoliaProvisioningConfig } from "./provisioning/config";

export type ShopifySearchClient = Pick<
  IngestionClient,
  | "listAuthentications"
  | "listSources"
  | "listTasks"
  | "listDestinations"
  | "listTransformations"
  | "createDestination"
  | "updateDestination"
  | "createTransformation"
  | "updateTransformation"
  | "customPost"
  | "customPut"
  | "runTask"
  | "getRun"
  | "listEvents"
>;
type ShopifySearchClientFactory = (
  ...args: Parameters<typeof ingestionClient>
) => ShopifySearchClient;

export interface ShopifySearchSource<E> {
  readonly storefronts: StoreConfiguration;
  readonly create: (
    provider: Effect.Effect<ConfigProvider.ConfigProvider>
  ) => Effect.Effect<
    {
      readonly domain: string;
      readonly shopCurrency: string;
      readonly loadCategories: (locales: readonly string[]) => Effect.Effect<
        ReadonlyMap<
          string,
          readonly {
            readonly id: string;
            readonly key: string;
            readonly label: string;
          }[]
        >,
        E
      >;
      readonly priceGroups?: readonly {
        readonly key: string;
        readonly currency: string;
        readonly locale: string;
        readonly storeKey: string;
        readonly companyLocationIds: readonly string[];
      }[];
      readonly contexts: readonly {
        readonly storeKey: string;
        readonly locale: string;
        readonly currency: string | undefined;
        readonly country: string;
        readonly language: string;
      }[];
    },
    E
  >;
}

const SourceInput = Schema.Struct({ shopURL: Schema.String });
const managedName = (index: string) => `Commerce search / ${index}`;

const waitForRun = Effect.fn("ShopifySearch.waitForRun")(function* (
  client: ShopifySearchClient,
  runID: string
) {
  for (let attempt = 0; attempt < 900; attempt += 1) {
    const run = yield* tryClient(
      "Shopify reindex status",
      async () => await client.getRun({ runID })
    );
    if (run.status === "finished" && run.outcome === "success") {
      return;
    }
    if (run.status === "finished" || run.status === "skipped") {
      const { events } = yield* tryClient(
        "Shopify reindex diagnostics",
        async () =>
          await client.listEvents({
            itemsPerPage: 20,
            runID,
            status: ["failed", "critical"],
          })
      );
      return yield* operationError(
        "Shopify reindex",
        new Error(
          `${run.reason ?? run.reasonCode ?? run.outcome}: ${events.map(({ type, status }) => `${type}/${status}`).join("; ")}`
        )
      );
    }
    yield* Effect.sleep("2 seconds");
  }
  return yield* operationError(
    "Shopify reindex",
    new Error(`Run ${runID} did not finish within 30 minutes`)
  );
});

/** Shopify's app owns extraction and authentication. We own additional tasks and domain indices. */
export const createShopifyCommerceSearch = <E>(
  source: ShopifySearchSource<E>,
  createClient: ShopifySearchClientFactory = ingestionClient
) => ({
  indexScope: shopifyProductIndexScope,
  prepare: (provider: Effect.Effect<ConfigProvider.ConfigProvider>) => {
    const configurationLayer = ConfigProvider.layer(provider);
    return Effect.gen(function* () {
      const native = yield* source.create(provider);
      const config = yield* AlgoliaProvisioningConfig;
      const sourceID = yield* Config.String("ALGOLIA_SHOPIFY_SOURCE_ID").pipe(
        Config.withDefault("")
      );
      const { shopCurrency } = native;
      const client = createClient(
        config.applicationId,
        Redacted.value(config.adminApiKey),
        config.region
      );
      const catalog = algoliaIngestionResourceCatalog(client);
      const sources = yield* tryClient(
        "Shopify source lookup",
        catalog.listSources
      );
      const candidates = sources.filter((candidate) => {
        if (
          candidate.type !== "shopify" ||
          (sourceID && candidate.sourceID !== sourceID)
        ) {
          return false;
        }
        const decoded = Schema.decodeUnknownOption(SourceInput)(
          candidate.input
        );
        if (decoded._tag === "None") {
          return false;
        }
        const address = decoded.value.shopURL;
        return (
          address === native.domain ||
          address === `https://${native.domain}` ||
          address === `https://${native.domain}/`
        );
      });
      const [nativeSource] = candidates;
      if (candidates.length !== 1 || !nativeSource) {
        return yield* operationError(
          "Shopify source lookup",
          new Error(
            `Install and connect the Algolia Shopify app for ${native.domain}. Bind ALGOLIA_SHOPIFY_SOURCE_ID when multiple matching sources exist.`
          )
        );
      }

      return {
        indexScope: shopifyProductIndexScope,
        provision: Effect.fn("ShopifySearch.provision")(function* (
          graph: AlgoliaIndexGraph
        ) {
          const administration = yield* AlgoliaAdministration;
          const categoriesByLocale = yield* native
            .loadCategories([
              ...new Set(
                graph.productPrimaries.flatMap(({ storefronts }) =>
                  storefronts.map(({ locale }) => locale)
                )
              ),
            ])
            .pipe(
              Effect.mapError((cause) =>
                operationError("Shopify collection labels", cause)
              )
            );
          const tasks = yield* tryClient(
            "Shopify task lookup",
            catalog.listTasks
          );
          const destinations = yield* tryClient(
            "Shopify destination lookup",
            catalog.listDestinations
          );
          // Validate every requested market before creating resources or publishing credentials.
          // oxlint-disable-next-line unicorn/no-array-method-this-argument -- Effect.forEach takes the iterable before its callback.
          const plans = yield* Effect.forEach(
            graph.productPrimaries,
            (primary) =>
              Effect.gen(function* () {
                const context = native.contexts.find(
                  (candidate) =>
                    candidate.storeKey === primary.storeKey &&
                    candidate.locale === primary.locale
                );
                if (!context?.currency) {
                  return yield* operationError(
                    "Shopify context",
                    new Error(
                      `Missing Store/locale/currency mapping for ${primary.storeKey}/${primary.locale}`
                    )
                  );
                }
                const { currency } = context;
                const productTaskCandidates = tasks.filter((task) => {
                  const destination = destinations.find(
                    (candidate) =>
                      candidate.destinationID === task.destinationID
                  );
                  return (
                    task.sourceID === nativeSource.sourceID &&
                    task.enabled &&
                    task.subscriptionAction === "save" &&
                    destination !== undefined &&
                    !destination.name.startsWith("Commerce search / ") &&
                    destination.input.recordType === "product"
                  );
                });
                const matching = (yield* Effect.forEach(
                  productTaskCandidates,
                  (task) =>
                    Schema.decodeUnknownEffect(ShopifyTaskInput)(
                      task.input
                    ).pipe(
                      Effect.mapError((cause) =>
                        operationError("Shopify task input", cause)
                      ),
                      Effect.map((input) =>
                        input.markets
                          .filter(
                            (market) =>
                              market.countries.includes(context.country) &&
                              market.countryCurrencyMapping[context.country] ===
                                currency &&
                              (market.locale === context.locale ||
                                market.locale.toLowerCase() ===
                                  context.language
                                    .replaceAll("_", "-")
                                    .toLowerCase())
                          )
                          .map((market) => ({
                            input: {
                              ...input,
                              markets: [
                                {
                                  ...market,
                                  countries: [context.country],
                                  countryCurrencyMapping: {
                                    [context.country]: currency,
                                  },
                                  indexName: primary.indexName,
                                },
                              ],
                              metafields: [
                                ...new Map(
                                  [
                                    ...(input.metafields ?? []),
                                    {
                                      key: "productType",
                                      namespace: "commerce",
                                      type: "string",
                                    },
                                    ...productAttributeFacets().map(
                                      ({ attribute }) => ({
                                        key: attribute.key,
                                        namespace: "commerce",
                                        type: "string",
                                      })
                                    ),
                                  ].map((field) => [
                                    `${field.namespace}.${field.key}`,
                                    field,
                                  ])
                                ).values(),
                              ],
                            },
                            recordType: "product" as const,
                            subscriptionAction: "save" as const,
                          }))
                      )
                    )
                )).flat();
                const [binding] = matching;
                if (matching.length !== 1 || !binding) {
                  return yield* operationError(
                    "Shopify market binding",
                    new Error(
                      `Enable exactly one product-level Products task for ${context.country}/${context.locale}/${context.currency} in the Algolia Shopify app's Markets indexing. Select Product indexing mode and publish products to Online Store as well as Headless.`
                    )
                  );
                }
                const priceGroups = native.priceGroups?.filter(
                  (group) =>
                    group.storeKey === primary.storeKey &&
                    group.locale === primary.locale &&
                    group.currency === currency
                );
                if (priceGroups?.length === 0) {
                  return yield* operationError(
                    "Shopify pricing groups",
                    new Error(
                      `No pricing groups are bound to ${primary.storeKey}/${primary.locale}/${currency}`
                    )
                  );
                }
                const categories = categoriesByLocale.get(context.locale);
                if (categories === undefined) {
                  return yield* operationError(
                    "Shopify collection labels",
                    new Error(
                      `Missing collection snapshot for ${context.locale}`
                    )
                  );
                }
                const configuration = JSON.stringify({
                  categories,
                  currency,
                  locale: context.locale,
                  model: productModel,
                  priceGroups: priceGroups?.map(
                    ({ key, companyLocationIds }) => ({
                      companyLocationIds,
                      key,
                    })
                  ),
                  shopCurrency,
                } satisfies ShopifySearchContext);
                const code = yield* tryClient(
                  "Shopify transformation generation",
                  shopifyTransformationSource
                );
                return { binding, code, configuration, primary };
              })
          );
          const key = yield* administration.configureConnectorKey({
            description: `${managedName(graph.prefix ?? "products")} writer`,
            indexNames: graph.productPrimaries.map(
              ({ indexName }) => indexName
            ),
          });
          const authenticationID =
            yield* administration.configureAlgoliaDestinationAuthentication({
              apiKey: key,
              applicationId: config.applicationId,
              name: `${managedName(graph.prefix ?? "products")} authentication`,
            });

          for (const { primary, binding, code, configuration } of plans) {
            const { replicas } = primary;
            yield* Console.log(
              `  Indexing Shopify products into ${primary.indexName}...`
            );
            const fields = {
              attributesForFaceting: [
                "searchable(category)",
                "categoryLabels",
                "availability",
                "price",
                "filterOnly(priceAudienceIds)",
                ...productSearchFacets().map(({ attribute, control }) =>
                  control === "refinement-list"
                    ? `searchable(attributeFacets.${attribute.key})`
                    : `attributeFacets.${attribute.key}`
                ),
              ],
              attributesToRetrieve: ["objectID", "productCard", "categories"],
              distinct: false,
              searchableAttributes: [
                "productCard.title",
                "unordered(productCard.description)",
                "category",
                "unordered(categories.label)",
                "unordered(attributeFacets)",
              ],
              unretrievableAttributes: ["priceAudienceIds"],
            };
            yield* administration.configureIndex({
              indexName: primary.indexName,
              settings: {
                ...fields,
                replicas: replicas.map(({ indexName }) => indexName),
              },
            });
            for (const replica of replicas) {
              yield* administration.configureIndex({
                indexName: replica.indexName,
                settings: {
                  ...fields,
                  ranking: [
                    `${replica.sort === "price-asc" ? "asc" : "desc"}(price)`,
                    "typo",
                    "geo",
                    "words",
                    "filters",
                    "proximity",
                    "attribute",
                    "exact",
                    "custom",
                  ],
                },
              });
            }
            const name = managedName(primary.indexName);
            const transformations = yield* tryClient(
              "Shopify transformation lookup",
              catalog.listTransformations
            );
            const existingTransformation = yield* namedResource(
              transformations,
              name,
              "Shopify transformation"
            );
            const configurationAuthenticationID =
              yield* administration.configureAlgoliaTransformationSecrets({
                name: `${name} configuration`,
                values: { CONFIGURATION: configuration },
              });
            const transformation = {
              authenticationIDs: [configurationAuthenticationID],
              description:
                "Maps Shopify attributes and shared pricing group records to domain search",
              input: { code },
              name,
              type: "code" as const,
            };
            const transformationID = existingTransformation
              ? (yield* tryClient(
                  "Shopify transformation update",
                  async () =>
                    await client.updateTransformation({
                      transformationCreate: transformation,
                      transformationID: existingTransformation.transformationID,
                    })
                )).transformationID
              : (yield* tryClient(
                  "Shopify transformation creation",
                  async () => await client.createTransformation(transformation)
                )).transformationID;
            const existingDestination = yield* namedResource(
              destinations,
              name,
              "Shopify destination"
            );
            const destinationInput = {
              authenticationID,
              input: {
                indexName: primary.indexName,
                recordType: binding.recordType,
              },
              name,
              transformationIDs: [transformationID],
            };
            const destinationID = existingDestination
              ? (yield* tryClient(
                  "Shopify destination update",
                  async () =>
                    await client.updateDestination({
                      destinationID: existingDestination.destinationID,
                      destinationUpdate: destinationInput,
                    })
                )).destinationID
              : (yield* tryClient(
                  "Shopify destination creation",
                  async () =>
                    await client.createDestination({
                      ...destinationInput,
                      type: "search",
                    })
                )).destinationID;
            const existingTask = tasks.find(
              (task) =>
                task.sourceID === nativeSource.sourceID &&
                task.destinationID === destinationID
            );
            const taskInput = {
              action: "replace" as const,
              destinationID,
              enabled: true,
              failureThreshold: 0,
              input: binding.input,
              // Fanout deletions cannot be keyed by the original product ID. A full replacement
              // reconciles removed products and obsolete group copies. B2C remains one-to-one.
              ...(native.priceGroups === undefined
                ? { subscriptionAction: binding.subscriptionAction }
                : { cron: "0 2 * * *" }),
            };
            // The SDK's custom methods preserve its transport/authentication while
            // accepting the managed app's newer, schema-validated Shopify task input.
            const taskResponse = yield* tryClient(
              existingTask ? "Shopify task update" : "Shopify task creation",
              async () =>
                existingTask
                  ? await client.customPut({
                      path: `2/tasks/${encodeURIComponent(existingTask.taskID)}`,
                      body: taskInput,
                    })
                  : await client.customPost({
                      path: "2/tasks",
                      body: { ...taskInput, sourceID: nativeSource.sourceID },
                    })
            );
            const { taskID } = yield* Schema.decodeUnknownEffect(
              ShopifyTaskResponse
            )(taskResponse).pipe(
              Effect.mapError((cause) =>
                operationError("Shopify task response", cause)
              )
            );
            const run = yield* tryClient(
              "Shopify initial reindex",
              async () => await client.runTask({ taskID })
            );
            yield* waitForRun(client, run.runID);
          }
          return { connectors: plans.length };
        }),
        storefronts: source.storefronts,
      };
    }).pipe(
      Effect.provide(
        Layer.provideMerge(AlgoliaProvisioningConfig.layer, configurationLayer)
      )
    );
  },
  storefronts: source.storefronts,
});
