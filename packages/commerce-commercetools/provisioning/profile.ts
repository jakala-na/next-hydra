/* oxlint-disable anti-slop-effect/no-service-constructor-imports -- This CLI composition root assembles provider-owned Migrate destinations. */
import { prepareCustomerProfile } from "@repo/commerce-core/provisioning/pipeline";
import type {
  ProfilePreparation,
  ProvisioningCatalog,
  ProvisioningStore,
} from "@repo/commerce-core/provisioning/pipeline";
import { Config, ConfigProvider, Effect } from "effect";
import { DestinationError } from "migrate-sdk";

import { makeCatalogDestination } from "../catalog/destination";
import { makeCatalogRegistry } from "../catalog/migrations";
import { CommercetoolsRestClient } from "../client/rest-client";
import { restClientLayerFrom } from "../client/rest-client-live";
import { makeCustomerDestination } from "./customers";
import { makeIdentityLinkDestination } from "./identity-links";
import { withTaxSetup } from "./tax";

const fail = () =>
  new DestinationError({
    message:
      "Configure Commercetools project, catalog Store/channel IDs and provisioning credentials.",
  });
export const prepareTargets = (config: ConfigProvider.ConfigProvider) =>
  Effect.gen(function* () {
    const target = yield* Config.all({
      distributionChannelId: Config.String(
        "COMMERCETOOLS_CATALOG_DISTRIBUTION_CHANNEL_ID"
      ),
      projectKey: Config.String("COMMERCETOOLS_PROJECT_KEY"),
      region: Config.String("COMMERCETOOLS_REGION"),
      storeKey: Config.String("COMMERCETOOLS_CATALOG_STORE_KEY"),
      supplyChannelId: Config.String("COMMERCETOOLS_CATALOG_SUPPLY_CHANNEL_ID"),
    }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, config));
    const client = yield* Effect.cached(
      Config.all({
        clientId: Config.String("COMMERCETOOLS_CLIENT_ID"),
        clientSecret: Config.Redacted("COMMERCETOOLS_CLIENT_SECRET"),
        scope: Config.String("COMMERCETOOLS_SCOPE"),
      }).pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, config),
        Effect.flatMap((credentials) =>
          CommercetoolsRestClient.pipe(
            Effect.provide(restClientLayerFrom({ ...target, ...credentials }))
          )
        ),
        Effect.map(({ apiRoot }) => apiRoot),
        Effect.mapError(fail)
      )
    );
    return {
      catalogDefinitions: (
        catalog: ProvisioningCatalog,
        store: ProvisioningStore
      ) =>
        makeCatalogRegistry({
          catalogs: catalog.catalogs,
          destination: makeCatalogDestination(
            client.pipe(Effect.map((apiRoot) => ({ ...target, apiRoot }))),
            catalog.catalogs
          ),
          store,
        }).definitions(),
      client,
      customers: makeCustomerDestination(client),
      linkIdentity: makeIdentityLinkDestination(client),
      target: `commercetools:${JSON.stringify(target)}`,
    };
  }).pipe(Effect.mapError(fail));
export const prepareB2CProfile = (options: ProfilePreparation) =>
  Effect.gen(function* () {
    const base = yield* prepareTargets(options.config);
    const targets = yield* withTaxSetup(options, base, base.client);
    return yield* prepareCustomerProfile(options, targets);
  }).pipe(
    Effect.mapError((cause) =>
      cause instanceof DestinationError
        ? cause
        : new DestinationError({
            message:
              "Invalid Commercetools B2C setup profile or target configuration.",
          })
    )
  );
