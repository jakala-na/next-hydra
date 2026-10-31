import { isDeepStrictEqual } from "node:util";

import type {
  ByProjectKeyRequestBuilder,
  Product,
  ProductUpdateAction,
} from "@commercetools/platform-sdk";
import type {
  Catalog,
  CatalogCategory,
  CatalogName,
  CatalogProduct,
} from "@repo/commerce-core/catalog";
import {
  loadCatalogSources,
  catalogByName,
} from "@repo/commerce-core/catalog/files";
import { productTypeDefinition } from "@repo/commerce-core/catalog/product-model";
import { Effect, Schema } from "effect";
import { DestinationError } from "migrate-sdk";

import {
  discountKey,
  categoryDraft,
  nativeImage,
  productDraft,
  selectionKey,
  variantAttributes,
  variantKey,
  variantPrice,
} from "./mapping";
import { productTypes } from "./schema";

export interface CatalogClient {
  readonly apiRoot: ByProjectKeyRequestBuilder;
  readonly storeKey: string;
  readonly distributionChannelId: string;
  readonly supplyChannelId: string;
}
const fail = (message: string) => new DestinationError({ message });
// Convert native SDK failures into Migrate item failures at the transport boundary.
const request = <A>(operation: () => Promise<A>) =>
  Effect.tryPromise({
    catch: (cause) =>
      new DestinationError({
        cause,
        message: "Commercetools catalog request failed",
      }),
    try: operation,
  });
const predicate = (key: string) => `key=${JSON.stringify(key)}`;
export const makeCatalogDestination = (
  client: Effect.Effect<CatalogClient, DestinationError>,
  catalogs: Readonly<Record<string, Catalog>> = loadCatalogSources()
) => {
  const salePredicate = (name: CatalogName) =>
    catalogByName(catalogs, name)
      .products.flatMap(({ variants }) =>
        variants.map(({ sku }) => `sku = ${JSON.stringify(sku)}`)
      )
      .join(" or ");

  const target = (name: CatalogName) =>
    Effect.gen(function* () {
      const { apiRoot, storeKey, distributionChannelId, supplyChannelId } =
        yield* client;
      const store = (yield* request(
        async () =>
          await apiRoot.stores().withKey({ key: storeKey }).get().execute()
      )).body;
      const supply = store.supplyChannels.find(
        ({ id }) => id === supplyChannelId
      );
      const distribution = store.distributionChannels.find(
        ({ id }) => id === distributionChannelId
      );
      if (supply === undefined || distribution === undefined) {
        return yield* fail(
          "The catalog Store needs an inventory supply channel and a price distribution channel before importing"
        );
      }
      const [discount] = (yield* request(
        async () =>
          await apiRoot
            .productDiscounts()
            .get({
              queryArgs: { limit: 1, where: predicate(discountKey(name)) },
            })
            .execute()
      )).body.results;
      if (discount === undefined) {
        return yield* fail("Catalog price discount has not been provisioned");
      }
      return {
        apiRoot,
        discountId: discount.id,
        distributionChannelId: distribution.id,
        store,
        supplyChannelId: supply.id,
      };
    });
  const ensureDefinitions = (name: CatalogName) =>
    Effect.gen(function* () {
      const { apiRoot, storeKey, distributionChannelId, supplyChannelId } =
        yield* client;
      const store = (yield* request(
        async () =>
          await apiRoot.stores().withKey({ key: storeKey }).get().execute()
      )).body;
      if (
        !store.supplyChannels.some(({ id }) => id === supplyChannelId) ||
        !store.distributionChannels.some(
          ({ id }) => id === distributionChannelId
        )
      ) {
        return yield* fail(
          "Configure supply and distribution channels on the target Store before importing"
        );
      }
      const requiredTypes = new Set<string>(
        catalogByName(catalogs, name).products.map(
          ({ productType }) => productType
        )
      );
      for (const draft of productTypes.filter(({ key }) =>
        requiredTypes.has(key)
      )) {
        const [current] = (yield* request(
          async () =>
            await apiRoot
              .productTypes()
              .get({ queryArgs: { limit: 1, where: predicate(draft.key) } })
              .execute()
        )).body.results;
        if (current === undefined) {
          yield* request(
            async () =>
              await apiRoot.productTypes().post({ body: draft }).execute()
          );
          continue;
        }
        for (const attribute of draft.attributes) {
          const existing = current.attributes?.find(
            ({ name }) => name === attribute.name
          );
          if (
            existing === undefined ||
            !isDeepStrictEqual(existing.type, attribute.type) ||
            existing.isRequired !== attribute.isRequired ||
            existing.attributeConstraint !== attribute.attributeConstraint
          ) {
            return yield* fail(
              `Product Type ${draft.key}.${attribute.name} differs from the JSON product model; reconcile it with the commerce schema migration before importing`
            );
          }
        }
      }
    });
  const ensureSelection = (name: CatalogName) =>
    Effect.gen(function* () {
      const { apiRoot, storeKey } = yield* client;
      const key = selectionKey(name);
      let [selection] = (yield* request(
        async () =>
          await apiRoot
            .productSelections()
            .get({ queryArgs: { limit: 1, where: predicate(key) } })
            .execute()
      )).body.results;
      selection ??= (yield* request(
        async () =>
          await apiRoot
            .productSelections()
            .post({
              body: {
                key,
                mode: "Individual",
                name: { "en-US": `Starter ${name} catalog` },
              },
            })
            .execute()
      )).body;
      if (selection.mode !== "Individual") {
        return yield* fail("Catalog selection must use Individual mode");
      }
      const discounts = (yield* request(
        async () =>
          await apiRoot
            .productDiscounts()
            .get({
              queryArgs: { limit: 1, where: predicate(discountKey(name)) },
            })
            .execute()
      )).body.results;
      const [discount] = discounts;
      const expectedPredicate = salePredicate(name);
      if (discount === undefined) {
        yield* request(
          async () =>
            await apiRoot
              .productDiscounts()
              .post({
                body: {
                  isActive: true,
                  key: discountKey(name),
                  name: { "en-US": `Starter ${name} prices` },
                  predicate: expectedPredicate,
                  sortOrder: name === "b2b" ? "0.982681" : "0.982682",
                  value: { type: "external" },
                },
              })
              .execute()
        );
      } else if (discount.value.type !== "external" || !discount.isActive) {
        return yield* fail(
          "The catalog external price discount has changed; reconcile it before importing"
        );
      }
      if (discount !== undefined && discount.predicate !== expectedPredicate) {
        yield* request(
          async () =>
            await apiRoot
              .productDiscounts()
              .withId({ ID: discount.id })
              .post({
                body: {
                  actions: [
                    { action: "changePredicate", predicate: expectedPredicate },
                  ],
                  version: discount.version,
                },
              })
              .execute()
        );
      }
      const store = (yield* request(
        async () =>
          await apiRoot.stores().withKey({ key: storeKey }).get().execute()
      )).body;
      const assignment = store.productSelections?.find(
        ({ productSelection }) => productSelection.id === selection.id
      );
      if (assignment === undefined || !assignment.active) {
        const action =
          assignment === undefined
            ? "addProductSelection"
            : "changeProductSelectionActive";
        yield* request(
          async () =>
            await apiRoot
              .stores()
              .withKey({ key: storeKey })
              .post({
                body: {
                  actions: [
                    {
                      action,
                      active: true,
                      productSelection: {
                        id: selection.id,
                        typeId: "product-selection",
                      },
                    },
                  ],
                  version: store.version,
                },
              })
              .execute()
        );
      }
      return selection.id;
    });
  const upsertCategory = (name: CatalogName, category: CatalogCategory) =>
    Effect.gen(function* () {
      const { apiRoot } = yield* client;
      const draft = categoryDraft(
        name,
        category,
        catalogByName(catalogs, name).defaultLocale
      );
      const [existing] = (yield* request(
        async () =>
          await apiRoot
            .categories()
            .get({ queryArgs: { limit: 1, where: predicate(category.key) } })
            .execute()
      )).body.results;
      if (existing === undefined) {
        return (yield* request(
          async () => await apiRoot.categories().post({ body: draft }).execute()
        )).body.id;
      }
      if (existing.externalId !== draft.externalId) {
        return yield* fail(
          `Category is not owned by this catalog: ${category.key}`
        );
      }
      return (yield* request(
        async () =>
          await apiRoot
            .categories()
            .withId({ ID: existing.id })
            .post({
              body: {
                actions: [
                  { action: "changeName", name: draft.name },
                  { action: "changeSlug", slug: draft.slug },
                  { action: "setDescription", description: draft.description },
                ],
                version: existing.version,
              },
            })
            .execute()
      )).body.id;
    });
  const upsertProduct = (name: CatalogName, product: CatalogProduct) =>
    Effect.gen(function* () {
      const destination = yield* target(name);
      const { apiRoot } = destination;
      const [current] = (yield* request(
        async () =>
          await apiRoot
            .products()
            .get({ queryArgs: { limit: 1, where: predicate(product.key) } })
            .execute()
      )).body.results;
      if (current === undefined) {
        return (yield* request(
          async () =>
            await apiRoot
              .products()
              .post({
                body: productDraft(
                  name,
                  product,
                  destination,
                  catalogByName(catalogs, name).defaultLocale
                ),
              })
              .execute()
        )).body.id;
      }
      const existing = [
        current.masterData.staged.masterVariant,
        ...current.masterData.staged.variants,
      ];
      if (
        existing.some(
          ({ sku, key }) =>
            sku === undefined ||
            key !== variantKey(name, sku) ||
            !product.variants.some((variant) => variant.sku === sku)
        )
      ) {
        return yield* fail(
          `Product ${product.key} is not owned by this catalog or has unexpected variants`
        );
      }
      const type = (yield* request(
        async () =>
          await apiRoot
            .productTypes()
            .withKey({ key: product.productType })
            .get()
            .execute()
      )).body;
      if (type.id !== current.productType.id) {
        return yield* fail(`Product Type changed for ${product.key}`);
      }
      const draft = productDraft(
        name,
        product,
        destination,
        catalogByName(catalogs, name).defaultLocale
      );
      const actions: ProductUpdateAction[] = [
        { action: "changeName", name: draft.name },
        { action: "changeSlug", slug: draft.slug },
        { action: "setDescription", description: draft.description },
      ];
      const commonAttributes = new Set(
        (type.attributes ?? [])
          .filter(
            ({ attributeConstraint }) => attributeConstraint === "SameForAll"
          )
          .map(({ name }) => name)
      );
      const referenceAttributes = new Set(
        productTypeDefinition(product.productType)
          .attributes.filter(({ type }) => type === "product-reference")
          .map(({ key }) => key)
      );
      const firstAttributes = variantAttributes(
        product.variants[0],
        product.productType
      );
      for (const attributeName of commonAttributes) {
        if (!referenceAttributes.has(attributeName)) {
          actions.push({
            action: "setAttributeInAllVariants",
            name: attributeName,
            value: firstAttributes.find(({ name }) => name === attributeName)
              ?.value,
          });
        }
      }
      for (const variant of product.variants) {
        const found = existing.find(({ sku }) => sku === variant.sku);
        if (found === undefined) {
          actions.push({
            action: "addVariant",
            attributes: variantAttributes(variant, product.productType).filter(
              ({ name }) => !referenceAttributes.has(name)
            ),
            images: variant.images.map(nativeImage),
            key: variantKey(name, variant.sku),
            prices: [variantPrice(variant, destination)],
            sku: variant.sku,
          });
        } else {
          actions.push({
            action: "setPrices",
            prices: [
              ...(found.prices ?? []).filter(
                (price) =>
                  !(
                    price.channel?.id === destination.distributionChannelId &&
                    price.value.currencyCode ===
                      variant.price.regular.currencyCode &&
                    price.customerGroup === undefined &&
                    price.country === undefined &&
                    price.validFrom === undefined &&
                    price.validUntil === undefined
                  )
              ),
              variantPrice(variant, destination),
            ],
            variantId: found.id,
          });
          // Native image updates are URL-based; rebuild the owned variant gallery to preserve source order and dimensions.
          for (const image of found.images ?? []) {
            actions.push({
              action: "removeImage",
              imageUrl: image.url,
              variantId: found.id,
            });
          }
          for (const image of variant.images) {
            actions.push({
              action: "addExternalImage",
              image: nativeImage(image),
              variantId: found.id,
            });
          }
          for (const attribute of variantAttributes(
            variant,
            product.productType
          )) {
            if (
              !commonAttributes.has(attribute.name) &&
              !referenceAttributes.has(attribute.name)
            ) {
              actions.push({
                action: "setAttribute",
                variantId: found.id,
                ...attribute,
              });
            }
          }
          for (const attribute of found.attributes ?? []) {
            if (
              !referenceAttributes.has(attribute.name) &&
              !commonAttributes.has(attribute.name) &&
              !Object.hasOwn(variant.attributes, attribute.name)
            ) {
              actions.push({
                action: "setAttribute",
                name: attribute.name,
                variantId: found.id,
              });
            }
          }
        }
      }
      yield* request(
        async () =>
          await apiRoot
            .products()
            .withId({ ID: current.id })
            .post({ body: { actions, version: current.version } })
            .execute()
      );
      return current.id;
    });
  const completeProduct = (
    name: CatalogName,
    product: CatalogProduct,
    id: string,
    collection: string,
    relatedIds: readonly string[],
    categoryIds: readonly string[],
    referenceIds: Readonly<Record<string, string>> = {}
  ) =>
    Effect.gen(function* () {
      const { apiRoot, supplyChannelId } = yield* target(name);
      let current: Product = (yield* request(
        async () => await apiRoot.products().withId({ ID: id }).get().execute()
      )).body;
      const { categories } = current.masterData.staged;
      const categoryActions: ProductUpdateAction[] = [
        ...categories
          .filter(({ id }) => !categoryIds.includes(id))
          .map(
            ({ id }): ProductUpdateAction => ({
              action: "removeFromCategory",
              category: { id, typeId: "category" },
            })
          ),
        ...categoryIds
          .filter((id) => !categories.some((category) => category.id === id))
          .map(
            (id): ProductUpdateAction => ({
              action: "addToCategory",
              category: { id, typeId: "category" },
            })
          ),
      ];
      if (categoryActions.length > 0) {
        current = (yield* request(
          async () =>
            await apiRoot
              .products()
              .withId({ ID: id })
              .post({
                body: { actions: categoryActions, version: current.version },
              })
              .execute()
        )).body;
      }
      if (
        productTypeDefinition(product.productType).attributes.some(
          ({ key }) => key === "relatedProducts"
        )
      ) {
        current = (yield* request(
          async () =>
            await apiRoot
              .products()
              .withId({ ID: id })
              .post({
                body: {
                  actions: [
                    {
                      action: "setAttributeInAllVariants",
                      name: "relatedProducts",
                      value: relatedIds.map((relatedId) => ({
                        id: relatedId,
                        typeId: "product",
                      })),
                    },
                  ],
                  version: current.version,
                },
              })
              .execute()
        )).body;
      }
      const referenceActions: ProductUpdateAction[] = [];
      for (const attribute of productTypeDefinition(
        product.productType
      ).attributes.filter(
        ({ type, key }) =>
          type === "product-reference" && key !== "relatedProducts"
      )) {
        for (const variant of product.variants) {
          const native = [
            current.masterData.staged.masterVariant,
            ...current.masterData.staged.variants,
          ].find(({ sku }) => sku === variant.sku);
          if (native === undefined) {
            return yield* fail(`Imported variant is missing: ${variant.sku}`);
          }
          const raw = variant.attributes[attribute.key];
          const resolve = (key: string) => {
            const id = referenceIds[key];
            if (id === undefined) {
              throw new Error(`Unresolved product reference: ${key}`);
            }
            return { id, typeId: "product" };
          };
          let value;
          if (raw !== undefined) {
            value = attribute.list
              ? Schema.decodeUnknownSync(Schema.Array(Schema.String))(raw).map(
                  resolve
                )
              : resolve(Schema.decodeUnknownSync(Schema.String)(raw));
          }
          if (attribute.variantConstraint === "same") {
            referenceActions.push({
              action: "setAttributeInAllVariants",
              name: attribute.key,
              value,
            });
            break;
          }
          referenceActions.push({
            action: "setAttribute",
            name: attribute.key,
            value,
            variantId: native.id,
          });
        }
      }
      if (referenceActions.length > 0) {
        current = (yield* request(
          async () =>
            await apiRoot
              .products()
              .withId({ ID: id })
              .post({
                body: { actions: referenceActions, version: current.version },
              })
              .execute()
        )).body;
      }
      for (const variant of product.variants) {
        const entries = (yield* request(
          async () =>
            await apiRoot
              .inventory()
              .get({
                queryArgs: {
                  limit: 1,
                  where: `sku=${JSON.stringify(variant.sku)} and supplyChannel(id=${JSON.stringify(supplyChannelId)})`,
                },
              })
              .execute()
        )).body.results;
        const [inventory] = entries;
        if (inventory === undefined) {
          yield* request(
            async () =>
              await apiRoot
                .inventory()
                .post({
                  body: {
                    quantityOnStock: variant.quantity,
                    sku: variant.sku,
                    supplyChannel: { id: supplyChannelId, typeId: "channel" },
                  },
                })
                .execute()
          );
        } else if (inventory.quantityOnStock !== variant.quantity) {
          yield* request(
            async () =>
              await apiRoot
                .inventory()
                .withId({ ID: inventory.id })
                .post({
                  body: {
                    actions: [
                      { action: "changeQuantity", quantity: variant.quantity },
                    ],
                    version: inventory.version,
                  },
                })
                .execute()
          );
        }
      }
      const assignments = (yield* request(
        async () =>
          await apiRoot
            .productSelections()
            .withId({ ID: collection })
            .products()
            .get({
              queryArgs: {
                limit: 1,
                where: `product(id=${JSON.stringify(id)})`,
              },
            })
            .execute()
      )).body.results;
      if (assignments.length === 0) {
        const selection = (yield* request(
          async () =>
            await apiRoot
              .productSelections()
              .withId({ ID: collection })
              .get()
              .execute()
        )).body;
        yield* request(
          async () =>
            await apiRoot
              .productSelections()
              .withId({ ID: collection })
              .post({
                body: {
                  actions: [
                    {
                      action: "addProduct",
                      product: { id, typeId: "product" },
                    },
                  ],
                  version: selection.version,
                },
              })
              .execute()
        );
      }
      yield* request(
        async () =>
          await apiRoot
            .products()
            .withId({ ID: id })
            .post({
              body: {
                actions: [{ action: "publish" }],
                version: current.version,
              },
            })
            .execute()
      );
    });
  return {
    completeProduct,
    ensureDefinitions,
    ensureSelection,
    upsertCategory,
    upsertProduct,
  };
};
export type CatalogDestination = ReturnType<typeof makeCatalogDestination>;
