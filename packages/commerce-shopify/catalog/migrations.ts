import { createHash } from "node:crypto";

import {
  CatalogCategory,
  CatalogProduct,
  catalogReferenceKeys,
} from "@repo/commerce-core/catalog";
import type { Catalog, CatalogName } from "@repo/commerce-core/catalog";
import {
  loadCatalogSources,
  catalogByName,
} from "@repo/commerce-core/catalog/files";
import { productModel } from "@repo/commerce-core/catalog/product-model";
import { Effect, Schema } from "effect";
import type { Layer } from "effect";
import {
  DestinationError,
  MigrationDefinition,
  MigrationDefinitionRegistry,
  MigrationReferenceLookup,
  SourceIdentity,
  Tracking,
} from "migrate-sdk";
import type { MigrationStore, MigrationStoreError } from "migrate-sdk";
import { InMemorySource } from "migrate-sdk/sources/in-memory";

import { attributeDefinitions } from "../product/attributes";
import type { CatalogDestination } from "./destination";
import { catalogTranslationLocales } from "./mapping";

const fingerprint = (value: Schema.Json) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const identity = SourceIdentity.make({
  id: "catalog-key@v1",
  schema: SourceIdentity.key("key", Schema.NonEmptyString),
});
const IdTracking = Tracking.record({
  id: "shopify-resource@v1",
  schema: Schema.Struct({ id: Schema.String }),
});
const source = <A, I extends Schema.Json>(
  schema: Schema.Codec<A, I>,
  items: readonly { readonly key: string; readonly item: I }[],
  revision = ""
) =>
  InMemorySource.make({
    identity,
    items: items.map(({ key, item }) => ({
      identityKey: key,
      item,
      version: `shopify-catalog-v4:${fingerprint([JSON.stringify(productModel), revision, item])}`,
    })),
    sourceSchema: schema,
  });

export const makeCatalogRegistry = (options: {
  readonly store: Layer.Layer<MigrationStore, MigrationStoreError>;
  readonly destination: CatalogDestination;
  readonly catalogs?: Readonly<Record<string, Catalog>>;
}) => {
  const { destination, store } = options;
  const catalogs = options.catalogs ?? loadCatalogSources();
  const makeCatalog = (name: CatalogName) => {
    const catalog = catalogByName(catalogs, name);
    if (catalog === undefined) {
      throw new Error(`Missing catalog: ${name}`);
    }
    const { products } = catalog;
    const definitions = MigrationDefinition.make({
      group: name,
      id: `${name}-attribute-definitions`,
      process: () => destination.ensureDefinitions(name),
      source: source(
        Schema.String,
        [
          {
            item: fingerprint([
              attributeDefinitions,
              catalog.defaultLocale,
              catalog.products.map(({ translations }) =>
                Object.keys(translations)
              ),
              catalog.categories.map(({ translations }) =>
                Object.keys(translations)
              ),
            ]),
            key: "commerce-attributes",
          },
        ],
        "catalog-locales-and-store-attribution-v2"
      ),
      store,
    });

    const collection = MigrationDefinition.make({
      dependencies: { required: [definitions.id] },
      group: name,
      id: `${name}-collection`,
      process: () =>
        destination
          .ensureCollection(name)
          .pipe(Effect.flatMap((id) => Tracking.setRecord({ id }))),
      source: source(Schema.String, [{ item: name, key: name }]),
      store,
      tracking: IdTracking,
    });
    const categories = MigrationDefinition.make({
      dependencies: { required: [definitions.id] },
      execution: { process: { concurrency: 1 } },
      group: name,
      id: `${name}-categories`,
      process: (entry) =>
        destination
          .upsertCategory(name, entry.item)
          .pipe(Effect.flatMap((id) => Tracking.setRecord({ id }))),
      source: source(
        CatalogCategory,
        catalog.categories.map((item) => ({ item, key: item.key })),
        catalog.defaultLocale
      ),
      store,
      tracking: IdTracking,
    });
    const catalogSource = source(
      CatalogProduct,
      products.map((item) => ({ item, key: item.key })),
      JSON.stringify([
        catalog.defaultLocale,
        catalogTranslationLocales(catalog),
      ])
    );
    const importedProducts = MigrationDefinition.make({
      dependencies: { required: [collection.id, categories.id] },
      execution: { process: { concurrency: 1 } },
      group: name,
      id: `${name}-products`,
      process: (entry) =>
        destination
          .upsertProduct(name, entry.item)
          .pipe(Effect.flatMap((id) => Tracking.setRecord({ id }))),
      source: catalogSource,
      store,
      tracking: IdTracking,
    });
    const publishedProducts = MigrationDefinition.make({
      dependencies: { required: [importedProducts.id] },
      execution: { process: { concurrency: 1 } },
      group: name,
      id: `${name}-publication`,
      process: Effect.fn("ShopifyCatalog.publish")(function* (entry) {
        const references = yield* MigrationReferenceLookup;
        const product = yield* references.lookup({
          definition: importedProducts,
          sourceIdentityKey: entry.item.key,
        });
        const targetCollection = yield* references.lookup({
          definition: collection,
          sourceIdentityKey: name,
        });
        if (
          product?.status !== "migrated" ||
          targetCollection?.status !== "migrated"
        ) {
          return yield* new DestinationError({
            message:
              "Catalog product or collection has not imported successfully",
          });
        }
        const related = yield* Effect.forEach((key: string) =>
          references
            .lookup({ definition: importedProducts, sourceIdentityKey: key })
            .pipe(
              Effect.flatMap((reference) =>
                reference?.status === "migrated"
                  ? Effect.succeed(reference.trackingRecord.id)
                  : new DestinationError({
                      message: `Related product has not imported successfully: ${key}`,
                    })
              )
            )
        )(entry.item.relatedProductKeys);
        const referenceEntries = yield* Effect.forEach(
          catalogReferenceKeys(entry.item),
          (key) =>
            references
              .lookup({ definition: importedProducts, sourceIdentityKey: key })
              .pipe(
                Effect.flatMap((reference) =>
                  reference?.status === "migrated"
                    ? Effect.succeed([
                        key,
                        reference.trackingRecord.id,
                      ] as const)
                    : new DestinationError({
                        message: `Referenced product has not imported successfully: ${key}`,
                      })
                )
              )
        );
        const categoryIds = yield* Effect.forEach((key: string) =>
          references
            .lookup({ definition: categories, sourceIdentityKey: key })
            .pipe(
              Effect.flatMap((reference) =>
                reference?.status === "migrated"
                  ? Effect.succeed(reference.trackingRecord.id)
                  : new DestinationError({
                      message: `Category has not imported successfully: ${key}`,
                    })
              )
            )
        )(entry.item.categoryKeys);
        yield* destination.completeProduct(
          name,
          entry.item,
          product.trackingRecord.id,
          targetCollection.trackingRecord.id,
          related,
          categoryIds,
          Object.fromEntries(referenceEntries)
        );
        yield* Tracking.setRecord({ id: product.trackingRecord.id });
      }),
      source: catalogSource,
      store,
      tracking: IdTracking,
    });
    return [
      definitions,
      collection,
      categories,
      importedProducts,
      publishedProducts,
    ] as const;
  };
  return MigrationDefinitionRegistry.make({
    definitions: Object.keys(catalogs).flatMap(makeCatalog),
  });
};
