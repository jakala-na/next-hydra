import { CommerceSearchIndexingFailure } from "@repo/commerce-core/search-indexing";
import { Effect, Schema } from "effect";

import type { CatalogAdmin } from "../catalog/admin";
import { shopifyLocale } from "../catalog/mapping";

const CollectionPage = Schema.Struct({
  collections: Schema.Struct({
    nodes: Schema.Array(
      Schema.Struct({
        handle: Schema.NonEmptyString,
        legacyResourceId: Schema.String.check(Schema.isPattern(/^\d+$/u)),
        title: Schema.NonEmptyString,
        translations: Schema.Array(
          Schema.Struct({ key: Schema.String, value: Schema.String })
        ),
      })
    ),
    pageInfo: Schema.Struct({
      endCursor: Schema.NullOr(Schema.String),
      hasNextPage: Schema.Boolean,
    }),
  }),
});

export const readSearchLocales = Effect.fn("ShopifySearch.locales")(function* (
  admin: CatalogAdmin
) {
  const data = yield* admin.request(
    "SearchPublishedLocales",
    "query SearchPublishedLocales { shopLocales { locale primary published } }"
  );
  const { shopLocales } = yield* Schema.decodeUnknownEffect(
    Schema.Struct({
      shopLocales: Schema.Array(
        Schema.Struct({
          locale: Schema.String,
          primary: Schema.Boolean,
          published: Schema.Boolean,
        })
      ),
    })
  )(data);
  return shopLocales.filter(({ published }) => published);
});

/** Snapshot native titles once per language, joined to product memberships by collection ID. */
export const loadSearchCategories = Effect.fn("ShopifySearch.categories")(
  function* (
    admin: CatalogAdmin,
    locales: readonly string[],
    readLocales: ReturnType<typeof readSearchLocales>
  ) {
    const available = (yield* readLocales).map(({ locale }) => locale);
    const snapshots = new Map<
      string,
      readonly { id: string; key: string; label: string }[]
    >();
    const result = new Map<
      string,
      readonly { id: string; key: string; label: string }[]
    >();
    for (const locale of new Set(locales)) {
      const nativeLocale = yield* Effect.try({
        catch: (cause) =>
          new CommerceSearchIndexingFailure({
            cause,
            message: `Enable and publish the Shopify locale for ${locale} before provisioning search`,
            operation: "resolveIndexingContext",
          }),
        try: () => shopifyLocale(locale, available),
      });
      let categories = snapshots.get(nativeLocale);
      if (categories === undefined) {
        const entries: { id: string; key: string; label: string }[] = [];
        let after: string | null = null;
        const cursors = new Set<string>();
        while (true) {
          const page: Record<string, Schema.Json> = yield* admin.request(
            "SearchCollections",
            "query SearchCollections($locale:String!, $after:String) { collections(first:100, after:$after) { nodes { legacyResourceId handle title translations(locale:$locale) { key value } } pageInfo { hasNextPage endCursor } } }",
            { after, locale: nativeLocale }
          );
          const { collections } =
            yield* Schema.decodeUnknownEffect(CollectionPage)(page);
          entries.push(
            ...collections.nodes.map((collection) => ({
              id: collection.legacyResourceId,
              key: collection.handle,
              label:
                collection.translations.find(
                  ({ key, value }) => key === "title" && value.length > 0
                )?.value ?? collection.title,
            }))
          );
          if (!collections.pageInfo.hasNextPage) {
            break;
          }
          const cursor = collections.pageInfo.endCursor;
          if (!cursor || cursors.has(cursor)) {
            return yield* new CommerceSearchIndexingFailure({
              message: "Shopify returned an invalid collection cursor",
              operation: "resolveIndexingContext",
            });
          }
          cursors.add(cursor);
          after = cursor;
        }
        categories = entries;
        snapshots.set(nativeLocale, categories);
      }
      result.set(locale, categories);
    }
    return result;
  }
);

const ProductMembershipPage = Schema.Struct({
  node: Schema.NullOr(
    Schema.Struct({
      collections: Schema.Struct({
        nodes: Schema.Array(Schema.Struct({ handle: Schema.NonEmptyString })),
        pageInfo: Schema.Struct({
          endCursor: Schema.NullOr(Schema.String),
          hasNextPage: Schema.Boolean,
        }),
      }),
    })
  ),
});

/** Resolve canonical collection keys for a bounded sample of already indexed products. */
export const loadSearchProductCollectionKeys = Effect.fn(
  "ShopifySearch.productCollections"
)(function* (admin: CatalogAdmin, productIds: readonly string[]) {
  const memberships = new Map<string, readonly string[]>();
  // oxlint-disable-next-line unicorn/no-array-method-this-argument -- Effect.forEach takes the iterable before its callback.
  yield* Effect.forEach(
    new Set(productIds),
    (id) =>
      Effect.gen(function* () {
        const keys = new Set<string>();
        const cursors = new Set<string>();
        let after: string | null = null;
        while (true) {
          const data: Record<string, Schema.Json> = yield* admin.request(
            "SearchProductCollections",
            "query SearchProductCollections($id:ID!, $after:String) { node(id:$id) { ... on Product { collections(first:100, after:$after) { nodes { handle } pageInfo { hasNextPage endCursor } } } } }",
            { after, id }
          );
          const { node } = yield* Schema.decodeUnknownEffect(
            ProductMembershipPage
          )(data);
          if (!node) {
            return;
          }
          for (const { handle } of node.collections.nodes) {
            keys.add(handle);
          }
          if (!node.collections.pageInfo.hasNextPage) {
            memberships.set(id, [...keys]);
            return;
          }
          const cursor = node.collections.pageInfo.endCursor;
          if (!cursor || cursors.has(cursor)) {
            return yield* new CommerceSearchIndexingFailure({
              message: "Shopify returned an invalid product collection cursor",
              operation: "resolveIndexingContext",
            });
          }
          cursors.add(cursor);
          after = cursor;
        }
      }),
    { concurrency: 2, discard: true }
  );
  return memberships;
});
