import type {
  ByProjectKeyRequestBuilder,
  TaxCategoryUpdateAction,
} from "@commercetools/platform-sdk";
import { validateTaxClassMappings } from "@repo/commerce-core/catalog/tax";
import type { CatalogTaxSetup } from "@repo/commerce-core/catalog/tax";
import { readProfileDocument } from "@repo/commerce-core/provisioning/pipeline";
import type {
  CustomerProvisioningTargets,
  ProfilePreparation,
  ProvisioningCatalog,
  ProvisioningStore,
} from "@repo/commerce-core/provisioning/pipeline";
import {
  loadTaxSetup,
  makeTaxDefinition,
} from "@repo/commerce-core/provisioning/tax";
import { Effect, Schema } from "effect";
import { DestinationError } from "migrate-sdk";

const NativeKey = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9_-]{2,256}$/u)
);
export const TaxRate = Schema.Struct({
  amount: Schema.Finite.check(
    Schema.isGreaterThanOrEqualTo(0),
    Schema.isLessThanOrEqualTo(1)
  ),
  country: Schema.String.check(Schema.isPattern(/^[A-Z]{2}$/u)),
  includedInPrice: Schema.Boolean,
  key: NativeKey,
  name: Schema.NonEmptyString,
  state: Schema.optionalKey(Schema.NonEmptyString),
});
export const CommercetoolsTaxConfig = Schema.Struct({
  classes: Schema.NonEmptyArray(
    Schema.Struct({
      taxClassKey: Schema.NonEmptyString,
      taxCategoryKey: NativeKey,
      rates: Schema.NonEmptyArray(TaxRate),
    })
  ),
  countryTaxRateFallbackEnabled: Schema.optionalKey(Schema.Boolean),
  shippingMethods: Schema.Array(
    Schema.Struct({
      shippingMethodKey: NativeKey,
      taxClassKey: Schema.NonEmptyString,
    })
  ),
});
export type CommercetoolsTaxConfig = typeof CommercetoolsTaxConfig.Type;

export const validateTaxConfig = (
  setup: CatalogTaxSetup,
  config: CommercetoolsTaxConfig
) => {
  validateTaxClassMappings(
    setup,
    config.classes.map(({ taxClassKey }) => taxClassKey)
  );
  if (
    new Set(config.classes.map(({ taxCategoryKey }) => taxCategoryKey)).size !==
    config.classes.length
  ) {
    throw new Error(
      "Map each Tax Class to a different native Tax Category key."
    );
  }
  for (const mapping of config.classes) {
    if (
      new Set(mapping.rates.map(({ key }) => key)).size !==
        mapping.rates.length ||
      new Set(
        mapping.rates.map(({ country, state }) =>
          JSON.stringify([country, state])
        )
      ).size !== mapping.rates.length
    ) {
      throw new Error(
        `Tax rate keys and country/state pairs must be unique: ${mapping.taxClassKey}`
      );
    }
  }
  if (
    new Set(
      config.shippingMethods.map(({ shippingMethodKey }) => shippingMethodKey)
    ).size !== config.shippingMethods.length ||
    config.shippingMethods.some(
      ({ taxClassKey }) => !setup.classes.some(({ key }) => key === taxClassKey)
    )
  ) {
    throw new Error(
      "Shipping Method tax mappings must have unique native keys and reference a declared Tax Class."
    );
  }
};

const request = <A>(operation: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    catch: (cause) =>
      new DestinationError({
        cause,
        message: `Commercetools tax setup failed: ${operation}. Check provisioning scopes and native resource versions.`,
      }),
    try: run,
  });

export const applyTaxSetup = (
  client: Effect.Effect<ByProjectKeyRequestBuilder, DestinationError>,
  setup: CatalogTaxSetup,
  config: CommercetoolsTaxConfig,
  products: ReadonlyMap<string, string>
) =>
  Effect.gen(function* () {
    const api = yield* client;
    const categoryIds = new Map<string, string>();
    for (const mapping of config.classes) {
      const classification = setup.classes.find(
        ({ key }) => key === mapping.taxClassKey
      );
      if (!classification) {
        return yield* new DestinationError({
          message: `Unknown Tax Class: ${mapping.taxClassKey}`,
        });
      }
      const [current] = (yield* request(
        `read Tax Category ${mapping.taxCategoryKey}`,
        async () =>
          await api
            .taxCategories()
            .get({
              queryArgs: {
                limit: 1,
                where: `key=${JSON.stringify(mapping.taxCategoryKey)}`,
              },
            })
            .execute()
      )).body.results;
      if (!current) {
        const created = (yield* request(
          `create Tax Category ${mapping.taxCategoryKey}`,
          async () =>
            await api
              .taxCategories()
              .post({
                body: {
                  description: classification.description,
                  key: mapping.taxCategoryKey,
                  name: classification.name,
                  rates: [...mapping.rates],
                },
              })
              .execute()
        )).body;
        categoryIds.set(mapping.taxClassKey, created.id);
        continue;
      }
      const actions: TaxCategoryUpdateAction[] = [];
      if (current.name !== classification.name) {
        actions.push({ action: "changeName", name: classification.name });
      }
      if (current.description !== classification.description) {
        actions.push({
          action: "setDescription",
          description: classification.description,
        });
      }
      for (const rate of mapping.rates) {
        const existing = current.rates.find(({ key }) => key === rate.key);
        const conflict = current.rates.find(
          (candidate) =>
            candidate.country === rate.country &&
            candidate.state === rate.state &&
            candidate.key !== rate.key
        );
        if (conflict) {
          return yield* new DestinationError({
            message: `Tax Category ${mapping.taxCategoryKey} already has a differently keyed rate for ${rate.country}/${rate.state ?? "country"}. Reconcile it explicitly.`,
          });
        }
        if (!existing) {
          actions.push({ action: "addTaxRate", taxRate: rate });
        } else if (
          existing.name !== rate.name ||
          existing.country !== rate.country ||
          existing.state !== rate.state ||
          existing.amount !== rate.amount ||
          existing.includedInPrice !== rate.includedInPrice ||
          (existing.subRates?.length ?? 0) > 0
        ) {
          actions.push({
            action: "replaceTaxRate",
            taxRate: rate,
            taxRateKey: rate.key,
          });
        }
      }
      if (actions.length) {
        yield* request(
          `update Tax Category ${mapping.taxCategoryKey}`,
          async () =>
            await api
              .taxCategories()
              .withId({ ID: current.id })
              .post({ body: { version: current.version, actions } })
              .execute()
        );
      }
      categoryIds.set(mapping.taxClassKey, current.id);
    }
    const fallback = config.countryTaxRateFallbackEnabled;
    if (fallback !== undefined) {
      const project = (yield* request(
        "read project tax settings",
        async () => await api.get().execute()
      )).body;
      if ((project.carts.countryTaxRateFallbackEnabled ?? false) !== fallback) {
        yield* request(
          "set country tax rate fallback",
          async () =>
            await api
              .post({
                body: {
                  actions: [
                    {
                      action: "changeCountryTaxRateFallbackEnabled",
                      countryTaxRateFallbackEnabled: fallback,
                    },
                  ],
                  version: project.version,
                },
              })
              .execute()
        );
      }
    }
    for (const assignment of setup.products) {
      const id = categoryIds.get(assignment.taxClassKey);
      if (!id) {
        return yield* new DestinationError({
          message: `Missing native Tax Category: ${assignment.taxClassKey}`,
        });
      }
      const productId = products.get(assignment.productKey);
      if (!productId) {
        return yield* new DestinationError({
          message: `Missing published Product: ${assignment.productKey}`,
        });
      }
      const product = (yield* request(
        `read Product ${assignment.productKey}`,
        async () =>
          await api.products().withId({ ID: productId }).get().execute()
      )).body;
      if (product.taxCategory?.id !== id) {
        yield* request(
          `assign Product ${assignment.productKey}`,
          async () =>
            await api
              .products()
              .withId({ ID: product.id })
              .post({
                body: {
                  version: product.version,
                  actions: [
                    {
                      action: "setTaxCategory",
                      taxCategory: { typeId: "tax-category", id },
                    },
                  ],
                },
              })
              .execute()
        );
      }
    }
    for (const assignment of config.shippingMethods) {
      const id = categoryIds.get(assignment.taxClassKey);
      if (!id) {
        return yield* new DestinationError({
          message: `Missing native Tax Category: ${assignment.taxClassKey}`,
        });
      }
      const shipping = (yield* request(
        `read Shipping Method ${assignment.shippingMethodKey}`,
        async () =>
          await api
            .shippingMethods()
            .withKey({ key: assignment.shippingMethodKey })
            .get()
            .execute()
      )).body;
      if (shipping.taxCategory.id !== id) {
        yield* request(
          `assign Shipping Method ${assignment.shippingMethodKey}`,
          async () =>
            await api
              .shippingMethods()
              .withId({ ID: shipping.id })
              .post({
                body: {
                  version: shipping.version,
                  actions: [
                    {
                      action: "changeTaxCategory",
                      taxCategory: { typeId: "tax-category", id },
                    },
                  ],
                },
              })
              .execute()
        );
      }
    }
  });

export const withTaxSetup = <T extends CustomerProvisioningTargets>(
  options: ProfilePreparation,
  targets: T,
  client: Effect.Effect<ByProjectKeyRequestBuilder, DestinationError>
) =>
  Effect.gen(function* () {
    const tax = yield* loadTaxSetup(options);
    if (!tax) {
      return targets;
    }
    const config = yield* readProfileDocument(
      CommercetoolsTaxConfig,
      tax.configFile
    ).pipe(
      Effect.mapError(
        (cause) =>
          new DestinationError({
            cause,
            message: "Invalid Commercetools --tax-config JSON.",
          })
      )
    );
    yield* Effect.try({
      catch: (cause) =>
        new DestinationError({
          cause,
          message:
            cause instanceof Error
              ? cause.message
              : "Invalid Commercetools tax mappings.",
        }),
      try: () => {
        validateTaxConfig(tax.setup, config);
      },
    });
    return {
      ...targets,
      catalogDefinitions: (
        catalog: ProvisioningCatalog,
        store: ProvisioningStore
      ) => {
        const definitions = targets.catalogDefinitions(catalog, store);
        return [
          ...definitions,
          makeTaxDefinition({
            apply: (products) =>
              applyTaxSetup(client, tax.setup, config, products),
            dependencies: definitions,
            products: Object.entries(catalog.catalogs).flatMap(
              ([name, source]) => {
                const definition = definitions.find(
                  ({ id }) => id === `${name}-publication`
                );
                if (!definition) {
                  throw new Error(
                    `Missing catalog publication definition: ${name}`
                  );
                }
                return source.products.map(({ key }) => ({ definition, key }));
              }
            ),
            revision: [
              "commercetools-tax-v1",
              JSON.stringify([tax.setup, config, catalog.catalogs]),
            ],
            store,
          }),
        ];
      },
    };
  });
