import { createHash } from "node:crypto";

import { makeJsonMigration } from "@repo/cli-core/json-migrations";
import type { ProvisionedResource } from "@repo/cli-core/json-migrations";
import { Effect, Schema } from "effect";
import type { Layer } from "effect";
import {
  DestinationError,
  MigrationDefinitionRegistry,
  MigrationReferenceLookup,
} from "migrate-sdk";
import type {
  AnySelfContainedMigrationDefinition,
  MigrationStore,
  MigrationStoreError,
} from "migrate-sdk";

import type { CommerceContentMigrations } from "./commerce";
import {
  ContentResource,
  ContentAsset,
  ContentArticle,
  ContentPage,
  ContentNavigation,
  ContentAnnouncement,
} from "./model";
import type { ContentProfile, ContentDependencies } from "./model";
import { entryIdentity } from "./profile";

/** Private provider operations, not migration source records. */
interface AssetTask {
  readonly key: string;
  readonly phase: "assets";
  readonly sourceKey: string;
}
interface LocalizedTask {
  readonly key: string;
  readonly locale: string;
  readonly phase: "content" | "navigation" | "announcements" | "publication";
  readonly sourceKey: string;
}
export type ContentTask = AssetTask | LocalizedTask;
export interface ContentDestination {
  readonly target: string;
  readonly publicationTarget?: string;
  readonly write: (
    task: ContentTask,
    profile: ContentProfile,
    previous?: ProvisionedResource,
    dependencies?: ContentDependencies
  ) => Effect.Effect<ContentResource, DestinationError>;
}
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const nativeId = (
  definition: AnySelfContainedMigrationDefinition,
  key: string
) =>
  Effect.gen(function* () {
    const lookup = yield* MigrationReferenceLookup;
    const result = yield* lookup
      .lookup({ definition, sourceIdentityKey: key })
      .pipe(
        Effect.mapError(
          () =>
            new DestinationError({
              message: `Cannot read migrated dependency ${definition.id}: ${key}`,
            })
        )
      );
    if (result?.status !== "migrated") {
      return yield* new DestinationError({
        message: `Dependency has not migrated: ${definition.id}/${key}`,
      });
    }
    return (yield* Schema.decodeUnknownEffect(
      Schema.Struct({ id: Schema.NonEmptyString })
    )(result.trackingRecord).pipe(
      Effect.mapError(
        () =>
          new DestinationError({
            message: `Invalid migrated identity: ${definition.id}/${key}`,
          })
      )
    )).id;
  });
export const contentMigrationNames = [
  "assets",
  "articles",
  "pages",
  "navigation",
  "announcements",
  "article-publications",
  "page-publications",
] as const;

/** Each source is an entity collection; SDK dependencies resolve native identities. */
export const makeContentRegistry = (
  profile: ContentProfile,
  destination: ContentDestination,
  store: Layer.Layer<MigrationStore, MigrationStoreError>,
  assetVersions: Readonly<Record<string, string>>,
  commerce?: CommerceContentMigrations
) =>
  Effect.gen(function* () {
    // Corrections reapply the profile through the same tracked native identities.
    const revision = `cms-content-v4:${hash(profile)}`;
    const prefix = `${profile.model.key}-cms-${hash(destination.target).slice(0, 10)}-`;
    const projectStore = commerce?.store ?? store;
    /** Translations need the identity of the default-locale record. */
    const defaultLocaleFirst = <Item extends { readonly locale: string }>(
      items: readonly Item[]
    ) => {
      const isDefault = (item: Item) =>
        item.locale === profile.model.defaultLocale;
      return [
        ...items.filter(isDefault),
        ...items.filter((item) => !isDefault(item)),
      ];
    };
    const AssetSource = Schema.Struct({
      ...ContentAsset.fields,
      sourceVersion: Schema.String,
    });
    const assets = yield* makeJsonMigration({
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (asset, _lookup, previous) =>
          destination.write(
            { key: asset.key, phase: "assets", sourceKey: asset.key },
            profile,
            previous
          ),
      },
      group: "cms-content",
      id: `${prefix}assets`,
      input: {
        items: profile.assets.map((asset) => ({
          ...asset,
          sourceVersion: assetVersions[asset.key] ?? asset.source,
        })),
        key: (asset) => asset.key,
        schema: AssetSource,
      },
      revision: `${revision}:${destination.publicationTarget ?? ""}`,
      store: projectStore,
    });
    const resolveAssets = (keys: readonly string[]) =>
      Effect.gen(function* () {
        const rows = yield* Effect.forEach([...new Set(keys)], (key) =>
          nativeId(assets, key).pipe(Effect.map((id) => [key, id] as const))
        );
        return Object.fromEntries(rows);
      });
    const orderedEntries = defaultLocaleFirst(profile.entries);
    const articles: AnySelfContainedMigrationDefinition =
      yield* makeJsonMigration({
        dependencies: [assets],
        destination: {
          entity: ContentResource,
          reference: (resource) => resource,
          write: (article, _lookup, previous) =>
            Effect.gen(function* () {
              const imageIds = yield* resolveAssets(
                article.imageKey ? [article.imageKey] : []
              );
              const entryId =
                article.locale === profile.model.defaultLocale
                  ? undefined
                  : yield* nativeId(
                      articles,
                      entryIdentity(article.key, profile.model.defaultLocale)
                    );
              return yield* destination.write(
                {
                  key: entryIdentity(article.key, article.locale),
                  locale: article.locale,
                  phase: "content",
                  sourceKey: article.key,
                },
                profile,
                previous,
                { assets: imageIds, categories: {}, entry: entryId }
              );
            }),
        },
        group: "cms-content",
        id: `${prefix}articles`,
        input: {
          items: orderedEntries.filter(
            (entry): entry is typeof ContentArticle.Type =>
              entry.type === "article"
          ),
          key: (entry) => entryIdentity(entry.key, entry.locale),
          schema: ContentArticle,
        },
        revision,
        store: projectStore,
      });
    const pages: AnySelfContainedMigrationDefinition = yield* makeJsonMigration(
      {
        dependencies: [
          assets,
          articles,
          ...(commerce ? [commerce.categories] : []),
        ],
        destination: {
          entity: ContentResource,
          reference: (resource) => resource,
          write: (page, _lookup, previous) =>
            Effect.gen(function* () {
              const imageIds = yield* resolveAssets(
                page.blocks.flatMap((block) =>
                  block.type === "hero" && block.imageKey
                    ? [block.imageKey]
                    : []
                )
              );
              const categoryIds: Record<string, string> = {};
              for (const block of page.blocks) {
                if (block.type === "product-collection" && block.categoryKey) {
                  if (!commerce) {
                    return yield* new DestinationError({
                      message:
                        "Supply the commerce source directory for category migration dependencies.",
                    });
                  }
                  categoryIds[block.categoryKey] = yield* nativeId(
                    commerce.categories,
                    block.categoryKey
                  );
                }
              }
              const entryId =
                page.locale === profile.model.defaultLocale
                  ? undefined
                  : yield* nativeId(
                      pages,
                      entryIdentity(page.key, profile.model.defaultLocale)
                    );
              return yield* destination.write(
                {
                  key: entryIdentity(page.key, page.locale),
                  locale: page.locale,
                  phase: "content",
                  sourceKey: page.key,
                },
                profile,
                previous,
                { assets: imageIds, categories: categoryIds, entry: entryId }
              );
            }),
        },
        group: "cms-content",
        id: `${prefix}pages`,
        input: {
          items: orderedEntries.filter(
            (entry): entry is typeof ContentPage.Type => entry.type === "page"
          ),
          key: (entry) => entryIdentity(entry.key, entry.locale),
          schema: ContentPage,
        },
        revision,
        store: projectStore,
      }
    );
    const menus = defaultLocaleFirst(profile.navigation);
    const navigation = yield* makeJsonMigration({
      dependencies: [articles, pages],
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (menu, _lookup, previous) =>
          destination.write(
            {
              key: entryIdentity(menu.key, menu.locale),
              locale: menu.locale,
              phase: "navigation",
              sourceKey: menu.key,
            },
            profile,
            previous
          ),
      },
      group: "cms-content",
      id: `${prefix}navigation`,
      input: {
        items: menus,
        key: (menu) => entryIdentity(menu.key, menu.locale),
        schema: ContentNavigation,
      },
      revision: `${revision}:${destination.publicationTarget ?? ""}`,
      store: projectStore,
    });
    const announcements = yield* makeJsonMigration({
      dependencies: [articles, pages],
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (item, _lookup, previous) =>
          destination.write(
            {
              key: entryIdentity(item.key, item.locale),
              locale: item.locale,
              phase: "announcements",
              sourceKey: item.key,
            },
            profile,
            previous
          ),
      },
      group: "cms-content",
      id: `${prefix}announcements`,
      input: {
        items: defaultLocaleFirst(profile.announcements),
        key: (item) => entryIdentity(item.key, item.locale),
        schema: ContentAnnouncement,
      },
      revision: `${revision}:${destination.publicationTarget ?? ""}`,
      store: projectStore,
    });
    const Publication = Schema.Struct({
      key: Schema.NonEmptyString,
      locale: Schema.String,
      published: Schema.Boolean,
      sourceKey: Schema.String,
    });
    const publications = [];
    for (const [kind, definition] of [
      ["article", articles],
      ["page", pages],
    ] as const) {
      const publication = yield* makeJsonMigration({
        dependencies: [definition, navigation, announcements],
        destination: {
          entity: ContentResource,
          reference: (resource) => resource,
          write: (item, _lookup, previous) =>
            Effect.gen(function* () {
              const entry = yield* nativeId(
                definition,
                entryIdentity(item.sourceKey, item.locale)
              );
              return yield* destination.write(
                {
                  key: item.key,
                  locale: item.locale,
                  phase: "publication",
                  sourceKey: item.sourceKey,
                },
                profile,
                previous,
                { assets: {}, categories: {}, entry }
              );
            }),
        },
        group: "cms-content",
        id: `${prefix + kind}-publications`,
        input: {
          items: orderedEntries
            .filter((entry) => entry.type === kind)
            .map((entry) => ({
              key: `${entryIdentity(entry.key, entry.locale)}@${
                destination.publicationTarget ?? "site"
              }`,
              locale: entry.locale,
              published: entry.published,
              sourceKey: entry.key,
            })),
          key: (item) => item.key,
          schema: Publication,
        },
        revision,
        store: projectStore,
      });
      publications.push(publication);
    }
    return MigrationDefinitionRegistry.make({
      definitions: [
        ...(commerce?.definitions ?? []),
        assets,
        articles,
        pages,
        navigation,
        announcements,
        ...publications,
      ],
    });
  });
