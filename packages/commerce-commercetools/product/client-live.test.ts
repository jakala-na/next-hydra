import { describe, expect, it } from "@effect/vitest";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import {
  AnonymousCommercePrincipal,
  AuthUserId,
  CustomerCommercePrincipal,
} from "@repo/commerce-core/domain/commerce-request-context";
import {
  CategoryId,
  ListProductCardsInput,
  ProductDiscovery,
  ProductSlug,
} from "@repo/commerce-core/product";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import {
  CommerceLocale,
  Store,
  StoreKey,
  resolveStore,
} from "@repo/commerce-core/store";
import { CombinedError, createClient, getOperationName } from "@urql/core";
import type { Exchange, Operation } from "@urql/core";
import { Effect, Layer } from "effect";
import { beforeEach, vi } from "vitest";
import { filter, fromPromise, mergeMap, pipe } from "wonka";

import { CommercetoolsGraphQLClient } from "../client/graphql-client";
import { CommercetoolsConfig } from "../config/config";
import { CommercetoolsProductDiscoveryClient } from "./client";
import { commercetoolsProductDiscoveryClientLayer } from "./client-live";
import { productDiscoveryLayerWithClient } from "./product-discovery";

interface Response {
  readonly data?: unknown;
  readonly error?: CombinedError;
}
const query =
  vi.fn<(document: unknown, variables: unknown) => Promise<Response>>();
let businessUnitGroups: string[] | null = null;
const respond = async ({
  query: document,
  variables,
}: Operation): Promise<Response> => {
  if (getOperationName(document) !== "BusinessUnitPricingGroups") {
    return await query(document, variables);
  }
  return {
    data: {
      businessUnit: {
        ...variables,
        customerGroupAssignments:
          businessUnitGroups === null
            ? null
            : businessUnitGroups.map((id) => ({ customerGroup: { id } })),
      },
    },
  };
};
const fixtureExchange: Exchange = () => (operations) =>
  pipe(
    operations,
    filter((operation) => operation.kind === "query"),
    mergeMap((operation) =>
      fromPromise(
        respond(operation).then(({ data, error }) => ({
          data,
          error,
          hasNext: false,
          operation,
          stale: false,
        }))
      )
    )
  );
const graphqlClientLayer = CommercetoolsGraphQLClient.testLayer(
  createClient({
    exchanges: [fixtureExchange],
    requestPolicy: "network-only",
    url: "https://commerce.example.test/graphql",
  })
);
const productClientLayer = commercetoolsProductDiscoveryClientLayer.pipe(
  Layer.provide(Layer.merge(graphqlClientLayer, CommercetoolsConfig.testLayer))
);

const { currency, locale } = resolveStore({
  locale: CommerceLocale.make("en-US"),
});
const storeWithKey = (storeKey: string) =>
  new Store({ currency, locale, storeKey: StoreKey.make(storeKey) });
let store = storeWithKey("catalog-test");

const contextLayer = (authenticated: boolean) =>
  Layer.succeed(
    CommerceContext,
    CommerceContext.of({
      customerPrincipal: () => Effect.die("not used"),
      customerProfile: () => Effect.die("not used"),
      principal: authenticated
        ? new CustomerCommercePrincipal({
            authUserId: AuthUserId.make("auth-user-1"),
            businessUnitId: CommerceBusinessUnitId.make("business-unit-1"),
            businessUnitKey: CommerceBusinessUnitKey.make("business-unit-1"),
            customerId: CommerceCustomerId.make("customer-1"),
            roles: ["admin", "buyer"],
          })
        : new AnonymousCommercePrincipal({}),
      store,
    })
  );

const run = <A, E>(
  program: Effect.Effect<A, E, ProductDiscovery>,
  authenticated = false
) =>
  program.pipe(
    Effect.provide(
      productDiscoveryLayerWithClient(productClientLayer).pipe(
        Layer.provide(contextLayer(authenticated))
      )
    )
  );

const storeResponse = {
  data: {
    store: {
      distributionChannels: [{ id: "distribution-channel-1", key: "sales" }],
      id: "store-1",
      supplyChannels: [
        { id: "supply-channel-1", key: "stock-1" },
        { id: "supply-channel-2", key: "stock-2" },
      ],
    },
  },
};

let storeSequence = 0;
const hit = (id: string, slug: string | null) => ({
  product: { id, masterData: { current: { slug } } },
});

describe("Commercetools Product Discovery", () => {
  beforeEach(() => {
    storeSequence += 1;
    store = storeWithKey(`catalog-test-${storeSequence}`);
    query.mockReset();
    businessUnitGroups = null;
  });

  describe("Commercetools Product Discovery GraphQL client", () => {
    it.effect(
      "translates a domain slug and Store into the exact Product Search query variables",
      () =>
        Effect.gen(function* () {
          query.mockResolvedValueOnce(storeResponse).mockResolvedValueOnce({
            data: { productsSearch: { results: [], total: 0 } },
          });

          yield* run(
            ProductDiscovery.use((service) =>
              service.findBySlug(ProductSlug.make("crawler-crane"))
            )
          );

          expect(query.mock.calls[1]?.[1]).toStrictEqual({
            currency: "USD",
            customerGroupId: undefined,
            customerGroupIds: undefined,
            distributionChannelId: "distribution-channel-1",
            locale: "en-US",
            query: {
              filter: [
                { exact: { field: "variants.stores", value: "store-1" } },
                {
                  exact: {
                    caseInsensitive: false,
                    field: "slug",
                    language: "en-US",
                    value: "crawler-crane",
                  },
                },
              ],
            },
            supplyChannelIds: ["supply-channel-1", "supply-channel-2"],
          });
        })
    );

    it.effect(
      "rejects ambiguous Store distribution channels before product discovery",
      () =>
        Effect.gen(function* () {
          query.mockResolvedValueOnce({
            data: {
              store: {
                distributionChannels: [
                  { id: "company-a" },
                  { id: "company-b" },
                ],
                supplyChannels: [],
              },
            },
          });
          const outcome = yield* run(
            ProductDiscovery.use((service) =>
              service.findBySlug(ProductSlug.make("crawler-crane"))
            )
          ).pipe(Effect.exit);
          expect(outcome._tag).toBe("Failure");
          expect(query).toHaveBeenCalledOnce();
        })
    );

    it.effect(
      "uses the authenticated customer's group for buyer-segment price selection",
      () =>
        Effect.gen(function* () {
          query
            .mockResolvedValueOnce(storeResponse)
            .mockResolvedValueOnce({
              data: { customer: { customerGroup: { id: "customer-group-1" } } },
            })
            .mockResolvedValueOnce({
              data: { productsSearch: { results: [], total: 0 } },
            });

          yield* run(
            ProductDiscovery.use((service) =>
              service.findBySlug(ProductSlug.make("crawler-crane"))
            ),
            true
          );

          expect(query.mock.calls[1]?.[1]).toStrictEqual({
            customerId: "customer-1",
          });
          expect(query.mock.calls[2]?.[1]).toMatchObject({
            customerGroupId: "customer-group-1",
          });
        })
    );

    it.effect(
      "translates category and limit while fixing localized title ordering",
      () =>
        Effect.gen(function* () {
          query.mockResolvedValueOnce(storeResponse).mockResolvedValueOnce({
            data: { productsSearch: { results: [], total: 0 } },
          });

          yield* run(
            ProductDiscovery.use((service) =>
              service.listCards(
                new ListProductCardsInput({
                  categoryId: CategoryId.make("category-1"),
                  limit: 3,
                })
              )
            )
          );

          expect(query.mock.calls[1]?.[1]).toMatchObject({
            limit: 3,
            query: {
              filter: [
                { exact: { field: "variants.stores", value: "store-1" } },
                { exact: { field: "categories", value: "category-1" } },
              ],
            },
            sort: [
              { field: "name", language: "en-US", order: "asc" },
              { field: "id", order: "asc" },
            ],
          });
        })
    );

    it.effect("omits the category filter when no category is selected", () =>
      Effect.gen(function* () {
        query.mockResolvedValueOnce(storeResponse).mockResolvedValueOnce({
          data: { productsSearch: { results: [], total: 0 } },
        });

        yield* run(
          ProductDiscovery.use((service) =>
            service.listCards(
              new ListProductCardsInput({
                limit: 3,
              })
            )
          )
        );

        expect(query.mock.calls[1]?.[1]).toMatchObject({
          limit: 3,
          query: { exact: { field: "variants.stores", value: "store-1" } },
        });
      })
    );

    it.effect(
      "lists every Product page of the Store and skips Products without a slug",
      () =>
        Effect.gen(function* () {
          query
            .mockResolvedValueOnce(storeResponse)
            .mockResolvedValueOnce({
              data: {
                productsSearch: {
                  results: [hit("product-1", "jacket"), hit("product-2", null)],
                  total: 3,
                },
              },
            })
            .mockResolvedValueOnce({
              data: {
                productsSearch: {
                  results: [hit("product-3", "backpack")],
                  total: 3,
                },
              },
            });

          const pages = yield* run(
            ProductDiscovery.use((service) => service.listPages())
          );

          expect(pages).toEqual([
            { id: "product-1", slug: "jacket" },
            { id: "product-3", slug: "backpack" },
          ]);
          expect(query.mock.calls[2]?.[1]).toMatchObject({
            offset: 2,
            query: { exact: { field: "variants.stores", value: "store-1" } },
          });
        })
    );

    it.effect("maps a GraphQL response error to ProductDiscoveryFailure", () =>
      Effect.gen(function* () {
        const graphqlFailure = new CombinedError({
          graphQLErrors: ["GraphQL unavailable"],
        });
        query
          .mockResolvedValueOnce(storeResponse)
          .mockResolvedValueOnce({ error: graphqlFailure });

        const failure = yield* run(
          ProductDiscovery.use((service) =>
            service
              .findBySlug(ProductSlug.make("crawler-crane"))
              .pipe(Effect.flip)
          )
        );

        expect(failure).toMatchObject({
          _tag: "ProductDiscoveryFailure",
          operation: "findBySlug",
        });
      })
    );
  });

  it.effect(
    "resolves native Business Unit groups independently of the employee group",
    () =>
      Effect.gen(function* () {
        businessUnitGroups = ["company-group"];
        query.mockResolvedValueOnce({
          data: {
            store: {
              distributionChannels: [{ id: "sales", key: "sales" }],
              id: "company-store",
              supplyChannels: [],
            },
          },
        });
        const context = yield* CommercetoolsProductDiscoveryClient.pipe(
          Effect.flatMap((client) =>
            client.resolveProductContext({
              businessUnitId: CommerceBusinessUnitId.make("company"),
              currency: store.currency,
              customerId: CommerceCustomerId.make("employee"),
              locale: store.locale,
              storeKey: store.storeKey,
            })
          ),
          Effect.provide(productClientLayer)
        );
        expect(context.customerGroupIds).toEqual(["company-group"]);
        expect(context.customerGroupId).toBeUndefined();
        expect(query).toHaveBeenCalledOnce();
      })
  );

  it.effect(
    "keeps an empty Business Unit assignment distinct from customer inheritance",
    () =>
      Effect.gen(function* () {
        businessUnitGroups = [];
        query
          .mockResolvedValueOnce(storeResponse)
          .mockResolvedValueOnce({ data: { productsSearch: { results: [] } } });
        yield* run(
          ProductDiscovery.use((service) =>
            service.findBySlug(ProductSlug.make("machine"))
          ),
          true
        );
        expect(query).toHaveBeenCalledTimes(2);
        expect(query.mock.calls[1]?.[1]).toMatchObject({
          customerGroupId: undefined,
          customerGroupIds: [],
        });
      })
  );

  it.effect(
    "passes all native Business Unit groups to product price selection",
    () =>
      Effect.gen(function* () {
        businessUnitGroups = ["gold-id", "regional-id", "gold-id"];
        query
          .mockResolvedValueOnce(storeResponse)
          .mockResolvedValueOnce({ data: { productsSearch: { results: [] } } });
        yield* run(
          ProductDiscovery.use((service) =>
            service.findBySlug(ProductSlug.make("machine"))
          ),
          true
        );
        expect(query).toHaveBeenCalledTimes(2);
        expect(query.mock.calls[1]?.[1]).toMatchObject({
          customerGroupId: undefined,
          customerGroupIds: ["gold-id", "regional-id"],
        });
      })
  );
});
