import { CommerceSearchIndexingFailure } from "@repo/commerce-core/search-indexing";
import { storeConfiguration } from "@repo/commerce-core/store";
import { Config, ConfigProvider, Effect, Schema } from "effect";
import type { DestinationError } from "migrate-sdk";

import { prepareAdminSettings } from "../admin/provisioning";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Provider CLI composition reuses its existing Admin transport and token cache.
import { makeCatalogAdmin } from "../catalog/admin";
import { shopifyLocale } from "../catalog/mapping";
import { ShopifyPurchasingPolicyBindings } from "../company/purchasing-policy-bindings";
import { shopifyConfiguration } from "../store";
import {
  countrySetMatches,
  readShopifyMarkets,
  searchMarketsQuery,
} from "./markets";
import type { ShopifyMarketProvisioningError } from "./markets";
import {
  loadSearchCategories,
  loadSearchProductCollectionKeys,
  readSearchLocales,
} from "./search-categories";

/** Provisioning reads only explicitly bound pricing Markets; storefront requests never load these lists. */
const loadPriceGroups = Effect.fn("ShopifySearch.priceGroups")(function* (
  admin: ReturnType<typeof makeCatalogAdmin>,
  bindings: ShopifyPurchasingPolicyBindings
) {
  if (bindings.length === 0) {
    return yield* new CommerceSearchIndexingFailure({
      message:
        "B2B search requires SHOPIFY_COMPANY_PURCHASING_POLICIES with explicit pricing group and Market Catalog bindings",
      operation: "resolveIndexingContext",
    });
  }
  const groups: {
    key: string;
    storeKey: string;
    locale: string;
    currency: string;
    companyLocationIds: readonly string[];
    marketId: string;
    catalogId: string;
  }[] = [];
  const cache = new Map<string, readonly string[]>();
  for (const binding of bindings) {
    const cacheKey = `${binding.pricingMarketId}/${binding.pricingCatalogId}/${binding.currency}`;
    let ids = cache.get(cacheKey);
    if (ids === undefined) {
      const members: string[] = [];
      let after: string | null = null;
      const cursors = new Set<string>();
      while (true) {
        const data: Record<string, Schema.Json> = yield* admin.request(
          "SearchPricingMarket",
          "query SearchPricingMarket($id:ID!, $after:String) { market(id:$id) { status catalogs(first:250) { nodes { id status publication { id } priceList { currency } } pageInfo { hasNextPage } } conditions { conditionTypes companyLocationsCondition { applicationLevel companyLocations(first:250, after:$after) { nodes { id } pageInfo { hasNextPage endCursor } } } } } }",
          { after, id: binding.pricingMarketId }
        );
        const { market } = yield* Schema.decodeUnknownEffect(
          Schema.Struct({
            market: Schema.Struct({
              catalogs: Schema.Struct({
                nodes: Schema.Array(
                  Schema.Struct({
                    id: Schema.String,
                    priceList: Schema.NullOr(
                      Schema.Struct({ currency: Schema.String })
                    ),
                    publication: Schema.NullOr(
                      Schema.Struct({ id: Schema.String })
                    ),
                    status: Schema.String,
                  })
                ),
                pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean }),
              }),
              conditions: Schema.Struct({
                companyLocationsCondition: Schema.Struct({
                  applicationLevel: Schema.String,
                  companyLocations: Schema.Struct({
                    nodes: Schema.Array(
                      Schema.Struct({
                        id: Schema.String.check(
                          Schema.isPattern(
                            /^gid:\/\/shopify\/CompanyLocation\/\d+$/u
                          )
                        ),
                      })
                    ),
                    pageInfo: Schema.Struct({
                      hasNextPage: Schema.Boolean,
                      endCursor: Schema.NullOr(Schema.String),
                    }),
                  }),
                }),
                conditionTypes: Schema.Array(Schema.String),
              }),
              status: Schema.String,
            }),
          })
        )(data);
        const catalog = market.catalogs.nodes.find(
          ({ id }) => id === binding.pricingCatalogId
        );
        const condition = market.conditions.companyLocationsCondition;
        if (
          market.status !== "ACTIVE" ||
          market.conditions.conditionTypes.length !== 1 ||
          market.conditions.conditionTypes[0] !== "COMPANY_LOCATION" ||
          condition.applicationLevel !== "SPECIFIC" ||
          market.catalogs.pageInfo.hasNextPage ||
          market.catalogs.nodes.length !== 1 ||
          catalog?.status !== "ACTIVE" ||
          catalog.publication !== null ||
          catalog.priceList?.currency !== binding.currency
        ) {
          return yield* new CommerceSearchIndexingFailure({
            message: `Pricing group ${binding.pricingGroupKey} requires one active price-only Market Catalog in ${binding.currency} with explicit company locations`,
            operation: "resolveIndexingContext",
          });
        }
        members.push(...condition.companyLocations.nodes.map(({ id }) => id));
        const page = condition.companyLocations.pageInfo;
        if (!page.hasNextPage) {
          break;
        }
        if (!page.endCursor || cursors.has(page.endCursor)) {
          return yield* new CommerceSearchIndexingFailure({
            message:
              "Shopify returned an invalid pricing group membership cursor",
            operation: "resolveIndexingContext",
          });
        }
        cursors.add(page.endCursor);
        after = page.endCursor;
      }
      ids = [...new Set(members)];
      cache.set(cacheKey, ids);
    }
    const existing = groups.find(
      (group) =>
        group.key === binding.pricingGroupKey &&
        group.storeKey === binding.storeKey &&
        group.locale === binding.locale
    );
    if (existing) {
      if (
        existing.marketId !== binding.pricingMarketId ||
        existing.currency !== binding.currency ||
        existing.catalogId !== binding.pricingCatalogId
      ) {
        return yield* new CommerceSearchIndexingFailure({
          message: "Ambiguous pricing group bindings",
          operation: "resolveIndexingContext",
        });
      }
      continue;
    }
    if (
      groups.some(
        (group) =>
          group.storeKey === binding.storeKey &&
          group.locale === binding.locale &&
          group.companyLocationIds.some((id) => ids.includes(id))
      )
    ) {
      return yield* new CommerceSearchIndexingFailure({
        message:
          "A company location belongs to multiple search pricing groups for the same Store/locale",
        operation: "resolveIndexingContext",
      });
    }
    groups.push({
      catalogId: binding.pricingCatalogId,
      companyLocationIds: ids,
      currency: binding.currency,
      key: binding.pricingGroupKey,
      locale: binding.locale,
      marketId: binding.pricingMarketId,
      storeKey: binding.storeKey,
    });
  }
  return groups;
});

const marketResolutionFailure = (message: string) =>
  new CommerceSearchIndexingFailure({
    message,
    operation: "resolveIndexingContext",
  });

const resolveSearchMarket = Effect.fn("ShopifySearch.market")(function* (
  readMarkets: Effect.Effect<
    Effect.Success<ReturnType<typeof readShopifyMarkets>>,
    DestinationError | ShopifyMarketProvisioningError
  >,
  readLocales: ReturnType<typeof readSearchLocales>,
  context: {
    readonly storeKey: string;
    readonly locale: string;
    readonly country: string;
    readonly currency: string;
  }
) {
  const mapping = shopifyConfiguration.stores.find(
    ({ storeKey, locale }) =>
      storeKey === context.storeKey && locale === context.locale
  );
  const desired = shopifyConfiguration.markets.find(
    ({ key }) => key === mapping?.marketKey
  );
  if (
    !desired ||
    mapping?.country !== context.country ||
    desired.currency !== context.currency
  ) {
    return yield* marketResolutionFailure(
      `Missing Shopify Market mapping for ${context.storeKey}/${context.locale}/${context.currency}`
    );
  }

  const markets = yield* readMarkets;
  const market = markets.find(({ handle }) => handle === desired.handle);
  const id = market?.id.match(/^gid:\/\/shopify\/Market\/(?<id>\d+)$/u)?.groups
    ?.id;
  if (
    !market ||
    !id ||
    market.status !== "ACTIVE" ||
    market.currencySettings?.baseCurrency.currencyCode !== context.currency ||
    (market.currencySettings.localCurrencies &&
      desired.countries.length !== 1) ||
    !countrySetMatches(market, desired)
  ) {
    return yield* marketResolutionFailure(
      `Shopify Market "${desired.handle}" must be active with the configured countries and ${context.currency}. Run commerce project provision --dry-run and reconcile the Market before provisioning search.`
    );
  }

  const locales = yield* readLocales;
  const locale = yield* Effect.try({
    try: () =>
      shopifyLocale(
        context.locale,
        locales.map((entry) => entry.locale)
      ),
    catch: () =>
      marketResolutionFailure(
        `Enable and publish the Shopify locale for ${context.locale} before provisioning search`
      ),
  });
  return {
    baseCurrency: context.currency,
    id,
    isMainIndex:
      market.primary === true &&
      locales.some((entry) => entry.locale === locale && entry.primary),
    locale,
    name: market.name,
  };
});

/** Native context remains owned by Shopify; Algolia owns its ingestion resources. */
export const makeCommerceSearchIndexingSource = (
  fetchApi: typeof fetch = globalThis.fetch
) => ({
  create: (
    provider: Effect.Effect<ConfigProvider.ConfigProvider>,
    companyPricing = false
  ) =>
    Effect.gen(function* () {
      const domain = yield* Config.NonEmptyString("SHOPIFY_STORE_DOMAIN");
      if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/u.test(domain)) {
        return yield* new CommerceSearchIndexingFailure({
          message: "SHOPIFY_STORE_DOMAIN must be a myshopify.com hostname",
          operation: "resolveIndexingContext",
        });
      }
      const config = yield* provider;
      const admin = makeCatalogAdmin(
        yield* prepareAdminSettings(config, fetchApi),
        fetchApi
      );
      const data = yield* admin.request(
        "SearchShopContext",
        "query SearchShopContext { shop { currencyCode } }"
      );
      const { shop } = yield* Schema.decodeUnknownEffect(
        Schema.Struct({
          shop: Schema.Struct({ currencyCode: Schema.NonEmptyString }),
        })
      )(data);
      const priceGroups = companyPricing
        ? yield* loadPriceGroups(
            admin,
            yield* Schema.decodeUnknownEffect(
              Schema.fromJsonString(ShopifyPurchasingPolicyBindings)
            )(
              yield* Config.String("SHOPIFY_COMPANY_PURCHASING_POLICIES").pipe(
                Config.withDefault("[]")
              )
            )
          )
        : undefined;
      const readMarkets = yield* Effect.cached(
        readShopifyMarkets((after) =>
          admin.request("SearchMarkets", searchMarketsQuery, { after })
        )
      );
      const readLocales = yield* Effect.cached(readSearchLocales(admin));
      const context = {
        contexts: shopifyConfiguration.stores.map((mapping) => ({
          ...mapping,
          currency: storeConfiguration.find(
            (store) =>
              store.storeKey === mapping.storeKey &&
              store.locale === mapping.locale
          )?.currency,
        })),
        domain,
        loadCategories: (locales: readonly string[]) =>
          loadSearchCategories(admin, locales, readLocales).pipe(
            Effect.mapError((cause) =>
              cause._tag === "CommerceSearchIndexingFailure"
                ? cause
                : new CommerceSearchIndexingFailure({
                    cause,
                    message:
                      "Could not load Shopify collection labels. Check read_products and read_locales access.",
                    operation: "resolveIndexingContext",
                  })
            )
          ),
        loadProductCollectionKeys: (productIds: readonly string[]) =>
          loadSearchProductCollectionKeys(admin, productIds).pipe(
            Effect.mapError((cause) =>
              cause._tag === "CommerceSearchIndexingFailure"
                ? cause
                : new CommerceSearchIndexingFailure({
                    cause,
                    message:
                      "Could not read Shopify product collection memberships. Check read_products access.",
                    operation: "resolveIndexingContext",
                  })
            )
          ),
        resolveMarket: (selection: Parameters<typeof resolveSearchMarket>[2]) =>
          resolveSearchMarket(readMarkets, readLocales, selection).pipe(
            Effect.mapError((cause) =>
              cause._tag === "CommerceSearchIndexingFailure"
                ? cause
                : new CommerceSearchIndexingFailure({
                    cause,
                    message:
                      "Could not read the Shopify Market or published locales. Check read_markets and read_locales access.",
                    operation: "resolveIndexingContext",
                  })
            )
          ),
        shopCurrency: shop.currencyCode,
      };
      return priceGroups === undefined ? context : { ...context, priceGroups };
    }).pipe(
      Effect.provide(ConfigProvider.layer(provider)),
      Effect.mapError((cause) =>
        cause._tag === "CommerceSearchIndexingFailure"
          ? cause
          : new CommerceSearchIndexingFailure({
              cause,
              message:
                "Could not resolve Shopify search context. Check Shopify Admin credentials, read_products and read_locales access; company search also requires read_companies and read_markets.",
              operation: "resolveIndexingContext",
            })
      )
    ),
  storefronts: storeConfiguration,
});

export const commerceSearchIndexingSource = makeCommerceSearchIndexingSource();

/** B2B recipe adds explicitly bound shared pricing groups at provisioning time. */
export const withCompanySearchIndexing = (
  source: typeof commerceSearchIndexingSource
) => ({
  ...source,
  create: (provider: Effect.Effect<ConfigProvider.ConfigProvider>) =>
    source.create(provider, true),
});
