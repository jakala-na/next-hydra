import { randomUUID } from "node:crypto";

import type {
  Catalog,
  CatalogCategory,
  CatalogImage,
  CatalogName,
  CatalogProduct,
} from "@repo/commerce-core/catalog";
import {
  loadCatalogSources,
  catalogByName,
} from "@repo/commerce-core/catalog/files";
import { productTypeDefinition } from "@repo/commerce-core/catalog/product-model";
import { ConfigProvider, Effect, Schema } from "effect";
import { DestinationError } from "migrate-sdk";

import { prepareAdminSettings } from "../admin/provisioning";
import { attributeDefinitions } from "../product/attributes";
import { modelMetafields, attributeField } from "../product/model";
import { OptionBindings } from "../product/options";
import { provisionStoreAttribution } from "../provisioning/store-attribution";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- This transport factory is a plain Admin client, not a contextual Effect service.
import { makeCatalogAdmin } from "./admin";
import { provisionCatalogLocales } from "./locales";
import {
  htmlText,
  catalogTranslationLocales,
  productOptionTranslations,
  shopifyLocale,
  productOptions,
  toMetafields,
  variantOptions,
  shopifyMoney,
} from "./mapping";
import { imageFilename, productImages } from "./media";
import { OptionResources, bindProductOptions } from "./options";

export const CatalogSettings = Schema.Struct({
  domain: Schema.String.check(
    Schema.isPattern(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/u)
  ),
  locationId: Schema.String.check(
    Schema.isPattern(/^gid:\/\/shopify\/Location\/\d+$/u)
  ),
  publicationId: Schema.String.check(
    Schema.isPattern(/^gid:\/\/shopify\/Publication\/\d+$/u)
  ),
  token: Schema.NonEmptyString,
});
export type CatalogSettings = typeof CatalogSettings.Type;
export const settingsFromEnvironment = (
  environment: Readonly<Record<string, string | undefined>>
) =>
  Effect.gen(function* () {
    const settings = yield* prepareAdminSettings(
      ConfigProvider.fromUnknown(environment)
    );
    return settings.pipe(
      Effect.flatMap((credentials) =>
        Schema.decodeUnknownEffect(CatalogSettings)({
          ...credentials,
          locationId: environment.SHOPIFY_CATALOG_LOCATION_ID,
          publicationId: environment.SHOPIFY_CATALOG_PUBLICATION_ID,
        }).pipe(
          Effect.mapError(
            () =>
              new DestinationError({
                message:
                  "Configure the catalog myshopify.com domain, location and publication IDs in catalog/.env",
              })
          )
        )
      )
    );
  });

const Metafield = Schema.Struct({
  key: Schema.String,
  namespace: Schema.String,
  type: Schema.String,
  value: Schema.String,
});
const MetafieldConnection = Schema.Struct({
  nodes: Schema.Array(Metafield),
  pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean }),
});
const VariantResource = Schema.Struct({
  id: Schema.String,
  inventoryItem: Schema.Struct({
    id: Schema.String,
    inventoryLevel: Schema.NullOr(
      Schema.Struct({
        quantities: Schema.Array(
          Schema.Struct({ name: Schema.String, quantity: Schema.Int })
        ),
      })
    ),
  }),
  metafields: MetafieldConnection,
  sku: Schema.NullOr(Schema.String),
});
const CollectionMembership = Schema.Struct({
  id: Schema.String,
  seedCatalog: Schema.NullOr(Schema.Struct({ value: Schema.String })),
  seedCategory: Schema.NullOr(Schema.Struct({ value: Schema.String })),
});
const ProductResource = Schema.Struct({
  collections: Schema.Struct({
    nodes: Schema.Array(CollectionMembership),
    pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean }),
  }),
  id: Schema.String,
  metafields: MetafieldConnection,
  tags: Schema.Array(Schema.String),
  variants: Schema.Struct({
    nodes: Schema.Array(VariantResource),
    pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean }),
  }),
});
export type ProductResource = typeof ProductResource.Type;
// Bound nested connections to keep the Admin preservation read below the single-query cost limit.
const resourceFields = `id collections(first:100) { nodes { id seedCatalog:metafield(namespace:"commerce",key:"seedCatalog") { value } seedCategory:metafield(namespace:"commerce",key:"seedCategory") { value } } pageInfo { hasNextPage } } tags metafields(first:20) { nodes { namespace key type value } pageInfo { hasNextPage } } variants(first:20) { nodes { id sku metafields(first:20) { nodes { namespace key type value } pageInfo { hasNextPage } } inventoryItem { id inventoryLevel(locationId:$locationId) { quantities(names:["available"]) { name quantity } } } } pageInfo { hasNextPage } }`;
const fail = (message: string) => new DestinationError({ message });
const managedTag = (name: CatalogName) => `catalog-seed:${name}`;
const collectionHandle = (name: CatalogName) => {
  if (name === "b2b") {
    return "equipment-catalog";
  }
  if (name === "b2c") {
    return "outdoor-catalog";
  }
  return `catalog-${name}`;
};
const collectionTitle = (name: CatalogName) => {
  if (name === "b2b") {
    return "Equipment";
  }
  if (name === "b2c") {
    return "Outdoor";
  }
  return name;
};

const mergeMetafields = (
  existing: readonly (typeof Metafield.Type)[],
  changes: readonly (typeof Metafield.Type)[]
) => [
  ...new Map(
    [...existing, ...changes].map((field) => [
      `${field.namespace}/${field.key}`,
      field,
    ])
  ).values(),
];

const definitionsFor = (
  ownerType: string
): readonly {
  readonly key: string;
  readonly name: string;
  readonly type: string;
}[] => {
  if (ownerType === "COLLECTION") {
    return [
      {
        key: "seedCatalog",
        name: "Seed catalog",
        type: "single_line_text_field",
      },
      {
        key: "seedCategory",
        name: "Seed category",
        type: "single_line_text_field",
      },
    ];
  }
  if (ownerType === "PRODUCTVARIANT") {
    return [
      ...attributeDefinitions.filter(({ key }) => key !== "productType"),
      {
        key: "variantImages",
        name: "Variant image gallery",
        type: "list.file_reference",
      },
    ];
  }
  return attributeDefinitions;
};

export const makeCatalogDestination = (options: {
  readonly settings: Effect.Effect<CatalogSettings, DestinationError>;
  readonly fetchApi?: typeof fetch;
  readonly catalogs?: Readonly<Record<string, Catalog>>;
}) => {
  const catalogs = options.catalogs ?? loadCatalogSources();
  const fetchApi = options.fetchApi ?? globalThis.fetch;
  const admin = makeCatalogAdmin(options.settings, fetchApi);
  const { request, mutation } = admin;
  const readProduct = Effect.fn("ShopifyCatalog.readProduct")(function* (
    handle: string
  ) {
    const settings = yield* options.settings;
    const data = yield* request(
      "readProduct",
      `query SeedProduct($handle:String!,$locationId:ID!) { product:productByIdentifier(identifier:{handle:$handle}) { ${resourceFields} } }`,
      { handle, locationId: settings.locationId }
    );
    const product = yield* Schema.decodeUnknownEffect(
      Schema.NullOr(ProductResource)
    )(data.product).pipe(
      Effect.mapError(() => fail("Invalid catalog product response"))
    );
    if (
      product !== null &&
      (product.collections.pageInfo.hasNextPage ||
        product.variants.pageInfo.hasNextPage ||
        product.metafields.pageInfo.hasNextPage ||
        product.variants.nodes.some(
          (variant) => variant.metafields.pageInfo.hasNextPage
        ))
    ) {
      return yield* fail(
        `Catalog product exceeds the importer's supported resource size: ${handle}`
      );
    }
    return product;
  });
  const assertOwned = (product: ProductResource, name: CatalogName) =>
    product.tags.includes(managedTag(name))
      ? Effect.void
      : fail("An existing product is not owned by this seed catalog");
  const preflight = Effect.fn("ShopifyCatalog.preflight")(function* (
    name: CatalogName
  ) {
    const settings = yield* options.settings;
    const data = yield* request(
      "preflight",
      `query CatalogTarget($location:ID!,$publication:ID!) { shop { currencyCode } location(id:$location) { id isActive } publication(id:$publication) { id } }`,
      { location: settings.locationId, publication: settings.publicationId }
    );
    const target = yield* Schema.decodeUnknownEffect(
      Schema.Struct({
        location: Schema.Struct({
          id: Schema.String,
          isActive: Schema.Literal(true),
        }),
        publication: Schema.Struct({ id: Schema.String }),
        shop: Schema.Struct({ currencyCode: Schema.String }),
      })
    )(data).pipe(
      Effect.mapError(() =>
        fail(
          "Catalog imports require an active inventory location and accessible publication"
        )
      )
    );
    if (
      catalogByName(catalogs, name).products.some(({ variants }) =>
        variants.some(
          ({ price }) => price.regular.currencyCode !== target.shop.currencyCode
        )
      )
    ) {
      return yield* fail("Catalog base prices must match the shop currency");
    }
    yield* provisionCatalogLocales(admin, catalogByName(catalogs, name));
    return target;
  });
  const ensureDefinitions = Effect.fn("ShopifyCatalog.ensureDefinitions")(
    function* (name: CatalogName) {
      for (const product of catalogByName(catalogs, name).products) {
        if (product.options.length > 3) {
          return yield* fail(
            `Shopify supports at most three variant options: ${product.key}`
          );
        }
        if (
          product.variants.some(
            (variant) => Object.keys(variant.attributes).length + 1 > 20
          )
        ) {
          return yield* fail(
            `The starter importer reads at most 20 variant metafields including its gallery: ${product.key}`
          );
        }
      }
      yield* preflight(name);
      yield* provisionStoreAttribution(admin, { dryRun: false });
      for (const { ownerType, namespace, entries } of [
        ...["PRODUCT", "PRODUCTVARIANT", "COLLECTION"].map((ownerType) => ({
          entries: definitionsFor(ownerType),
          namespace: "commerce",
          ownerType,
        })),
        {
          entries: [
            {
              key: "optionBindings",
              name: "Catalog option IDs",
              type: "json",
            },
          ],
          namespace: "commerce_shopify",
          ownerType: "PRODUCT",
        },
      ]) {
        const data = yield* request(
          "definitions",
          `query SeedDefinitions($owner:MetafieldOwnerType!,$namespace:String!) { metafieldDefinitions(first:100,namespace:$namespace,ownerType:$owner) { nodes { id key type { name } access { storefront } } } }`,
          { namespace, owner: ownerType }
        );
        const definitions = yield* Schema.decodeUnknownEffect(
          Schema.Struct({
            nodes: Schema.Array(
              Schema.Struct({
                access: Schema.Struct({
                  storefront: Schema.NullOr(Schema.String),
                }),
                id: Schema.String,
                key: Schema.String,
                type: Schema.Struct({ name: Schema.String }),
              })
            ),
          })
        )(data.metafieldDefinitions).pipe(
          Effect.mapError(() => fail("Invalid metafield definitions response"))
        );
        yield* Effect.forEach(
          entries,
          (definition) =>
            Effect.gen(function* () {
              const existing = definitions.nodes.find(
                (item) => item.key === definition.key
              );
              if (
                existing !== undefined &&
                existing.type.name !== definition.type
              ) {
                return yield* fail(
                  `Incompatible metafield definition: ${ownerType}/${definition.key}`
                );
              }
              if (existing === undefined) {
                yield* mutation(
                  "metafieldDefinitionCreate",
                  `mutation SeedDefinition($definition:MetafieldDefinitionInput!) { metafieldDefinitionCreate(definition:$definition) { userErrors { message } } }`,
                  {
                    definition: {
                      ...definition,
                      access: { storefront: "PUBLIC_READ" },
                      namespace,
                      ownerType,
                    },
                  }
                );
              } else if (existing.access.storefront !== "PUBLIC_READ") {
                yield* mutation(
                  "metafieldDefinitionUpdate",
                  `mutation SeedDefinitionAccess($definition:MetafieldDefinitionUpdateInput!) { metafieldDefinitionUpdate(definition:$definition) { userErrors { message } } }`,
                  {
                    definition: {
                      access: { storefront: "PUBLIC_READ" },
                      key: definition.key,
                      namespace,
                      ownerType,
                    },
                  }
                );
              }
            }),
          { concurrency: 1 }
        );
      }
    }
  );
  const ensureCollection = Effect.fn("ShopifyCatalog.ensureCollection")(
    function* (name: CatalogName) {
      const handle = collectionHandle(name);
      const data = yield* request(
        "collection",
        `query SeedCollection($handle:String!) { collectionByHandle(handle:$handle) { id metafield(namespace:"commerce",key:"seedCatalog") { value } } }`,
        { handle }
      );
      const existing = yield* Schema.decodeUnknownEffect(
        Schema.NullOr(
          Schema.Struct({
            id: Schema.String,
            metafield: Schema.NullOr(Schema.Struct({ value: Schema.String })),
          })
        )
      )(data.collectionByHandle).pipe(
        Effect.mapError(() => fail("Invalid catalog collection response"))
      );
      if (existing !== null) {
        if (existing.metafield?.value !== name) {
          return yield* fail(
            "An existing collection is not owned by this seed catalog"
          );
        }
        return existing.id;
      }
      const result = yield* mutation(
        "collectionCreate",
        `mutation SeedCollection($input:CollectionInput!) { collectionCreate(input:$input) { collection { id } userErrors { message } } }`,
        {
          input: {
            handle,
            metafields: [
              {
                key: "seedCatalog",
                namespace: "commerce",
                type: "single_line_text_field",
                value: name,
              },
            ],
            title: collectionTitle(name),
          },
        }
      );
      return (yield* Schema.decodeUnknownEffect(
        Schema.Struct({ id: Schema.String })
      )(result.collection).pipe(
        Effect.mapError(() => fail("Collection creation did not return an ID"))
      )).id;
    }
  );
  const translateFields = (
    id: string,
    fields: Readonly<Record<string, Readonly<Record<string, string>>>>
  ) =>
    Effect.gen(function* () {
      if (Object.keys(fields).length === 0) {
        return;
      }
      const response = yield* request(
        "translationContent",
        `query CatalogTranslation($id:ID!) { shopLocales { locale published } translatableResource(resourceId:$id) { translatableContent { key digest } } }`,
        { id }
      );
      const resource = yield* Schema.decodeUnknownEffect(
        Schema.Struct({
          translatableContent: Schema.Array(
            Schema.Struct({ digest: Schema.String, key: Schema.String })
          ),
        })
      )(response.translatableResource).pipe(
        Effect.mapError(() => fail("Unable to read translation digests"))
      );
      const locales = yield* Schema.decodeUnknownEffect(
        Schema.Array(
          Schema.Struct({ locale: Schema.String, published: Schema.Boolean })
        )
      )(response.shopLocales).pipe(
        Effect.mapError(() => fail("Unable to read translation locales"))
      );
      const translations = [];
      const nativeLocales = new Set<string>();
      for (const [locale, translation] of Object.entries(fields)) {
        const native = yield* Effect.try({
          catch: () => fail(`Shopify locale is unavailable: ${locale}`),
          try: () =>
            shopifyLocale(
              locale,
              locales
                .filter(({ published }) => published)
                .map(({ locale: key }) => key)
            ),
        });
        if (nativeLocales.has(native)) {
          return yield* fail(
            `Shopify locale collision for ${locale}; regional variants require an explicit Market translation strategy`
          );
        }
        nativeLocales.add(native);
        for (const [key, value] of Object.entries(translation)) {
          const digest = resource.translatableContent.find(
            (field) => field.key === key
          )?.digest;
          if (digest === undefined) {
            return yield* fail(
              `Shopify did not return the ${key} translation digest`
            );
          }
          translations.push({
            key,
            locale: native,
            translatableContentDigest: digest,
            value,
          });
        }
      }
      yield* mutation(
        "translationsRegister",
        `mutation CatalogTranslations($id:ID!,$translations:[TranslationInput!]!) { translationsRegister(resourceId:$id,translations:$translations) { userErrors { message } } }`,
        { id, translations }
      );
    });
  const translate = (id: string, content: CatalogCategory | CatalogProduct) =>
    translateFields(
      id,
      Object.fromEntries(
        Object.entries(content.translations).map(([locale, translated]) => [
          locale,
          {
            body_html: htmlText(translated.description),
            title: translated.title,
          },
        ])
      )
    );
  const completeProductOptions = (
    catalogName: CatalogName,
    id: string,
    product: CatalogProduct
  ) =>
    Effect.gen(function* () {
      const labels = productOptionTranslations(
        product,
        catalogTranslationLocales(catalogByName(catalogs, catalogName))
      );
      const response = yield* request(
        "optionBindings",
        `query CatalogOptionBindings($id:ID!) { product(id:$id) { options { id position optionValues { id } } variants(first:20) { nodes { sku selectedOptions { optionValue { id } } } pageInfo { hasNextPage } } } }`,
        { id }
      );
      const native = yield* Schema.decodeUnknownEffect(OptionResources)(
        response.product
      ).pipe(Effect.mapError(() => fail("Unable to read Shopify option IDs")));
      const bindings = yield* Effect.try({
        catch: (error) =>
          fail(
            error instanceof Error
              ? error.message
              : "Unable to bind Shopify option IDs"
          ),
        try: () => bindProductOptions(product, native),
      });
      const bindingValue = yield* Schema.encodeEffect(
        Schema.fromJsonString(OptionBindings)
      )(bindings).pipe(Effect.orDie);
      yield* mutation(
        "metafieldsSet",
        `mutation CatalogOptionIds($metafields:[MetafieldsSetInput!]!) { metafieldsSet(metafields:$metafields) { userErrors { message } } }`,
        {
          metafields: [
            {
              key: "optionBindings",
              namespace: "commerce_shopify",
              ownerId: id,
              type: "json",
              value: bindingValue,
            },
          ],
        }
      );
      for (const option of labels) {
        const target = bindings[option.key];
        if (target === undefined) {
          return yield* fail(`Missing bound option: ${option.key}`);
        }
        yield* translateFields(target.id, option.translations);
        for (const value of option.values) {
          if (Object.keys(value.translations).length === 0) {
            continue;
          }
          const valueId = target.values[value.key];
          if (valueId !== undefined) {
            yield* translateFields(valueId, value.translations);
          }
        }
      }
    });
  const upsertCategory = (name: CatalogName, category: CatalogCategory) =>
    Effect.gen(function* () {
      const response = yield* request(
        "category",
        `query CatalogCategory($handle:String!) { collectionByHandle(handle:$handle) { id owner:metafield(namespace:"commerce",key:"seedCatalog") { value } category:metafield(namespace:"commerce",key:"seedCategory") { value } } }`,
        { handle: category.key }
      );
      const current = yield* Schema.decodeUnknownEffect(
        Schema.NullOr(
          Schema.Struct({
            category: Schema.NullOr(Schema.Struct({ value: Schema.String })),
            id: Schema.String,
            owner: Schema.NullOr(Schema.Struct({ value: Schema.String })),
          })
        )
      )(response.collectionByHandle).pipe(
        Effect.mapError(() => fail("Invalid category collection response"))
      );
      if (
        current !== null &&
        (current.owner?.value !== name ||
          current.category?.value !== category.key)
      ) {
        return yield* fail(
          `Collection is not owned by this category: ${category.key}`
        );
      }
      const base = {
        descriptionHtml: htmlText(category.description),
        handle: category.key,
        title: category.title,
      };
      const result =
        current === null
          ? yield* mutation(
              "collectionCreate",
              `mutation CatalogCategoryCreate($input:CollectionInput!) { collectionCreate(input:$input) { collection { id } userErrors { message } } }`,
              {
                input: {
                  ...base,
                  metafields: [
                    {
                      key: "seedCatalog",
                      namespace: "commerce",
                      type: "single_line_text_field",
                      value: name,
                    },
                    {
                      key: "seedCategory",
                      namespace: "commerce",
                      type: "single_line_text_field",
                      value: category.key,
                    },
                  ],
                },
              }
            )
          : yield* mutation(
              "collectionUpdate",
              `mutation CatalogCategoryUpdate($input:CollectionInput!) { collectionUpdate(input:$input) { collection { id } userErrors { message } } }`,
              { input: { ...base, id: current.id } }
            );
      const collection = yield* Schema.decodeUnknownEffect(
        Schema.Struct({ id: Schema.String })
      )(result.collection).pipe(
        Effect.mapError(() => fail("Category write did not return an ID"))
      );
      yield* translate(collection.id, category);
      const settings = yield* options.settings;
      yield* mutation(
        "publishablePublish",
        `mutation CatalogCategoryPublish($id:ID!,$input:[PublicationInput!]!) { publishablePublish(id:$id,input:$input) { userErrors { message } } }`,
        {
          id: collection.id,
          input: [{ publicationId: settings.publicationId }],
        }
      );
      return collection.id;
    });
  const readImage = (product: CatalogProduct, image: CatalogImage) =>
    Effect.gen(function* () {
      const filename = yield* Effect.try({
        catch: () =>
          fail(
            "Shopify catalog images require a source URL with an explicit filename extension, for example /image.png."
          ),
        try: () => imageFilename(product, image),
      });
      const response = yield* request(
        "imageFile",
        `query CatalogImageFile($query:String!) { files(first:2,query:$query) { nodes { __typename id fileStatus } pageInfo { hasNextPage } } }`,
        { query: `filename:${JSON.stringify(filename)}` }
      );
      const files = yield* Schema.decodeUnknownEffect(
        Schema.Struct({
          nodes: Schema.Array(
            Schema.Struct({
              __typename: Schema.String,
              fileStatus: Schema.String,
              id: Schema.String,
            })
          ),
          pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean }),
        })
      )(response.files).pipe(
        Effect.mapError(() => fail("Invalid image file response"))
      );
      if (files.pageInfo.hasNextPage || files.nodes.length > 1) {
        return yield* fail(`Ambiguous catalog image filename: ${filename}`);
      }
      const [file] = files.nodes;
      if (
        file !== undefined &&
        (file.__typename !== "MediaImage" || file.fileStatus === "FAILED")
      ) {
        return yield* fail(`Catalog image needs reconciliation: ${filename}`);
      }
      return file;
    });
  const readyImageId = (product: CatalogProduct, image: CatalogImage) =>
    Effect.gen(function* () {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const file = yield* readImage(product, image);
        if (file?.fileStatus === "READY") {
          return file.id;
        }
        if (attempt < 5) {
          yield* Effect.sleep("2 seconds");
        }
      }
      return yield* fail(
        `Image is not ready yet: ${imageFilename(product, image)}; retry publication after Shopify finishes processing`
      );
    });
  const upsertProduct = Effect.fn("ShopifyCatalog.upsertProduct")(function* (
    name: CatalogName,
    product: CatalogProduct
  ) {
    if (product.variants.length > 20) {
      return yield* fail(
        "This starter import supports at most 20 variants per product; split or extend the paginated importer before importing this product"
      );
    }
    const existing = yield* readProduct(product.key);
    if (existing !== null) {
      yield* assertOwned(existing, name);
      if (
        existing.variants.nodes.some(
          (variant) =>
            !product.variants.some((input) => input.sku === variant.sku)
        )
      ) {
        return yield* fail(
          `Unexpected variants on seed product: ${product.key}; reconcile them before importing`
        );
      }
    }
    const selection = productOptions(product);
    const fields = [
      {
        key: "productType",
        namespace: "commerce",
        type: "single_line_text_field",
        value: product.productType,
      },
    ];
    const fileInputs = new Map<
      string,
      | { readonly id: string; readonly alt: string }
      | {
          readonly filename: string;
          readonly originalSource: string;
          readonly alt: string;
          readonly contentType: "IMAGE";
          readonly duplicateResolutionMode: "RAISE_ERROR";
        }
    >();
    for (const image of productImages(product)) {
      const existingFile = yield* readImage(product, image);
      fileInputs.set(
        image.url,
        existingFile === undefined
          ? {
              alt: image.altText ?? "",
              contentType: "IMAGE",
              duplicateResolutionMode: "RAISE_ERROR",
              filename: imageFilename(product, image),
              originalSource: image.url,
            }
          : { alt: image.altText ?? "", id: existingFile.id }
      );
    }
    const input = {
      descriptionHtml: htmlText(product.description),
      files: [...fileInputs.values()],
      handle: product.key,
      metafields: mergeMetafields(existing?.metafields.nodes ?? [], fields),
      productOptions: selection,
      productType: product.productType,
      status: "ACTIVE",
      tags: [...new Set([...(existing?.tags ?? []), managedTag(name)])],
      title: product.title,
      variants: product.variants.map((variant) => {
        const current = existing?.variants.nodes.find(
          (item) => item.sku === variant.sku
        );
        const mapped = {
          compareAtPrice:
            variant.price.discounted === undefined
              ? null
              : shopifyMoney(variant.price.regular),
          inventoryItem: { tracked: true },
          inventoryPolicy: "DENY",
          metafields: mergeMetafields(
            (current?.metafields.nodes ?? []).filter(
              (field) =>
                field.namespace !== "commerce" ||
                !modelMetafields().some(
                  (mapping) =>
                    mapping.productType === product.productType &&
                    mapping.key === field.key
                ) ||
                Object.hasOwn(variant.attributes, field.key)
            ),
            toMetafields(variant.attributes, product.productType)
          ),
          optionValues: variantOptions(product, variant),
          price: shopifyMoney(
            variant.price.discounted ?? variant.price.regular
          ),
          sku: variant.sku,
        };
        const [primary] = variant.images;
        const file =
          primary === undefined ? undefined : fileInputs.get(primary.url);
        const withFile = file === undefined ? mapped : { ...mapped, file };
        return current === undefined
          ? withFile
          : { ...withFile, id: current.id };
      }),
    };
    const result = yield* mutation(
      "productSet",
      `mutation SeedProduct($identifier:ProductSetIdentifiers!,$input:ProductSetInput!) { productSet(identifier:$identifier,input:$input,synchronous:true) { product { id } userErrors { message } } }`,
      { identifier: { handle: product.key }, input }
    );
    return (yield* Schema.decodeUnknownEffect(
      Schema.Struct({ id: Schema.String })
    )(result.product).pipe(
      Effect.mapError(() => fail("Product import did not return an ID"))
    )).id;
  });
  const completeProduct = Effect.fn("ShopifyCatalog.completeProduct")(
    function* (
      name: CatalogName,
      product: CatalogProduct,
      productId: string,
      rootCollectionId: string,
      relatedIds: readonly string[],
      categoryIds: readonly string[],
      referenceIds: Readonly<Record<string, string>> = {}
    ) {
      const settings = yield* options.settings;
      const current = yield* readProduct(product.key);
      if (current === null || current.id !== productId) {
        return yield* fail(
          "Tracked catalog product is missing or has changed identity"
        );
      }
      yield* assertOwned(current, name);
      if (current.collections.pageInfo.hasNextPage) {
        return yield* fail(
          "Product collection membership exceeds the importer reconciliation page"
        );
      }
      const removedCategories = current.collections.nodes
        .filter(
          (collection) =>
            collection.seedCatalog?.value === name &&
            collection.seedCategory !== null &&
            !categoryIds.includes(collection.id)
        )
        .map(({ id }) => id);
      if (removedCategories.length > 0) {
        yield* mutation(
          "productUpdate",
          `mutation CatalogCategoriesLeave($input:ProductUpdateInput!) { productUpdate(product:$input) { userErrors { message } } }`,
          { input: { collectionsToLeave: removedCategories, id: productId } }
        );
      }
      const imageIds = new Map<string, string>();
      for (const image of productImages(product)) {
        imageIds.set(image.url, yield* readyImageId(product, image));
      }
      for (const variant of product.variants) {
        const target = current.variants.nodes.find(
          (item) => item.sku === variant.sku
        );
        if (target === undefined) {
          return yield* fail(`Imported variant is missing: ${variant.sku}`);
        }
        yield* mutation(
          "metafieldsSet",
          `mutation CatalogVariantImages($metafields:[MetafieldsSetInput!]!) { metafieldsSet(metafields:$metafields) { userErrors { message } } }`,
          {
            metafields: [
              ...productTypeDefinition(product.productType)
                .attributes.filter(
                  (attribute) =>
                    attribute.type === "product-reference" &&
                    attribute.key !== "relatedProducts" &&
                    variant.attributes[attribute.key] !== undefined
                )
                .map((attribute) => {
                  const raw = variant.attributes[attribute.key];
                  const resolve = (key: string) => {
                    const id = referenceIds[key];
                    if (id === undefined) {
                      throw new Error(`Unresolved product reference: ${key}`);
                    }
                    return id;
                  };
                  const value = attribute.list
                    ? JSON.stringify(
                        Schema.decodeUnknownSync(Schema.Array(Schema.String))(
                          raw
                        ).map(resolve)
                      )
                    : resolve(Schema.decodeUnknownSync(Schema.String)(raw));
                  const field = attributeField(
                    product.productType,
                    attribute.key
                  );
                  return {
                    key: field.key,
                    namespace: "commerce",
                    ownerId: target.id,
                    type: field.type,
                    value,
                  };
                }),
              {
                key: "variantImages",
                namespace: "commerce",
                ownerId: target.id,
                type: "list.file_reference",
                value: JSON.stringify(
                  variant.images.map(({ url }) => imageIds.get(url))
                ),
              },
            ],
          }
        );
        const level = target.inventoryItem.inventoryLevel;
        if (level === null) {
          yield* mutation(
            "inventoryActivate",
            `mutation SeedStock($item:ID!,$location:ID!,$available:Int!,$idempotencyKey:String!) { inventoryActivate(inventoryItemId:$item,locationId:$location,available:$available) @idempotent(key:$idempotencyKey) { userErrors { message } } }`,
            {
              available: variant.quantity,
              idempotencyKey: randomUUID(),
              item: target.inventoryItem.id,
              location: settings.locationId,
            }
          );
        } else {
          const available = level.quantities.find(
            (quantity) => quantity.name === "available"
          )?.quantity;
          if (available === undefined) {
            return yield* fail(
              "Inventory level did not report available quantity"
            );
          }
          if (available !== variant.quantity) {
            yield* mutation(
              "inventorySetQuantities",
              `mutation SeedStock($input:InventorySetQuantitiesInput!,$idempotencyKey:String!) { inventorySetQuantities(input:$input) @idempotent(key:$idempotencyKey) { userErrors { message } } }`,
              {
                idempotencyKey: randomUUID(),
                input: {
                  name: "available",
                  quantities: [
                    {
                      changeFromQuantity: available,
                      inventoryItemId: target.inventoryItem.id,
                      locationId: settings.locationId,
                      quantity: variant.quantity,
                    },
                  ],
                  reason: "correction",
                },
              }
            );
          }
        }
      }
      if (
        productTypeDefinition(product.productType).attributes.some(
          ({ key }) => key === "relatedProducts"
        )
      ) {
        yield* mutation(
          "metafieldsSet",
          `mutation SeedReferences($metafields:[MetafieldsSetInput!]!) { metafieldsSet(metafields:$metafields) { userErrors { message } } }`,
          {
            metafields: [
              {
                key: "relatedProducts",
                namespace: "commerce",
                ownerId: productId,
                type: "list.product_reference",
                value: JSON.stringify(relatedIds),
              },
            ],
          }
        );
      }
      for (const collectionId of [rootCollectionId, ...categoryIds]) {
        const membership = yield* request(
          "collectionMembership",
          `query SeedMembership($id:ID!,$product:ID!) { collection(id:$id) { hasProduct(id:$product) } }`,
          { id: collectionId, product: productId }
        );
        const collection = yield* Schema.decodeUnknownEffect(
          Schema.Struct({ hasProduct: Schema.Boolean })
        )(membership.collection).pipe(
          Effect.mapError(() => fail("Tracked catalog collection is missing"))
        );
        if (!collection.hasProduct) {
          yield* mutation(
            "collectionAddProducts",
            `mutation SeedMembership($id:ID!,$products:[ID!]!) { collectionAddProducts(id:$id,productIds:$products) { userErrors { message } } }`,
            { id: collectionId, products: [productId] }
          );
        }
      }
      yield* translate(productId, product);
      yield* completeProductOptions(name, productId, product);
      for (const id of [rootCollectionId, productId]) {
        yield* mutation(
          "publishablePublish",
          `mutation SeedPublication($id:ID!,$input:[PublicationInput!]!) { publishablePublish(id:$id,input:$input) { userErrors { message } } }`,
          { id, input: [{ publicationId: settings.publicationId }] }
        );
      }
    }
  );
  return {
    completeProduct,
    ensureCollection,
    ensureDefinitions,
    upsertCategory,
    upsertProduct,
  };
};
export type CatalogDestination = ReturnType<typeof makeCatalogDestination>;
