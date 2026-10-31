import { CommerceSearchIndexingFailure } from "@repo/commerce-core/search-indexing";
import { storeConfiguration } from "@repo/commerce-core/store";
import { Config, ConfigProvider, Effect, Schema } from "effect";

import { prepareAdminSettings } from "../admin/provisioning";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Provider CLI composition reuses its existing Admin transport and token cache.
import { makeCatalogAdmin } from "../catalog/admin";
import { shopifyConfiguration } from "../store";

/** Native context remains owned by Shopify; Algolia owns its ingestion resources. */
export const commerceSearchIndexingSource = {
  create: (provider: Effect.Effect<ConfigProvider.ConfigProvider>) =>
    Effect.gen(function* () {
      const domain = yield* Config.NonEmptyString("SHOPIFY_STORE_DOMAIN");
      if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/u.test(domain)) {
        return yield* new CommerceSearchIndexingFailure({
          message: "SHOPIFY_STORE_DOMAIN must be a myshopify.com hostname",
          operation: "resolveIndexingContext",
        });
      }
      const config = yield* provider;
      const admin = makeCatalogAdmin(yield* prepareAdminSettings(config));
      const data = yield* admin.request(
        "SearchShopContext",
        "query SearchShopContext { shop { currencyCode } }"
      );
      const { shop } = yield* Schema.decodeUnknownEffect(
        Schema.Struct({
          shop: Schema.Struct({ currencyCode: Schema.NonEmptyString }),
        })
      )(data);
      return {
        contexts: shopifyConfiguration.stores.map((mapping) => ({
          ...mapping,
          currency: storeConfiguration.find(
            (store) =>
              store.storeKey === mapping.storeKey &&
              store.locale === mapping.locale
          )?.currency,
        })),
        domain,
        shopCurrency: shop.currencyCode,
      };
    }).pipe(
      Effect.provide(ConfigProvider.layer(provider)),
      Effect.mapError(
        (cause) =>
          new CommerceSearchIndexingFailure({
            cause,
            message:
              "Could not resolve Shopify search context. Check Shopify Admin credentials and shop access.",
            operation: "resolveIndexingContext",
          })
      )
    ),
  storefronts: storeConfiguration,
};
