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
  DestinationJournal,
  MigrationItemState,
  MigrationStore,
  MigrationStoreError,
  Tracking,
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
import type {
  ContentEntry,
  ContentLink,
  ContentProfile,
  ContentDependencies,
} from "./model";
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
export interface ContentDestination<R = never> {
  /** Providers that own publication within the item process can also run in draft mode. */
  readonly inlinePublication?: "publish" | "draft";
  /** URL-backed links can resolve forward references directly from the profile. */
  readonly linksByPath?: boolean;
  readonly pageStub?: (
    key: string,
    profile: ContentProfile,
    previous: MigrationItemState | null
  ) => Effect.Effect<ContentResource, DestinationError, R>;
  readonly target: string;
  readonly publicationTarget?: string;
  readonly write: (
    task: ContentTask,
    profile: ContentProfile,
    previous?: ProvisionedResource,
    dependencies?: ContentDependencies,
    journal?: DestinationJournal
  ) => Effect.Effect<ContentResource, DestinationError, R>;
}
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const nativeId = (
  definition: AnySelfContainedMigrationDefinition,
  key: string,
  stub = false
) =>
  Effect.gen(function* () {
    const lookup = yield* MigrationReferenceLookup;
    const result = yield* lookup
      .lookup({ definition, sourceIdentityKey: key, stub })
      .pipe(
        Effect.mapError(
          () =>
            new DestinationError({
              message: `Cannot read migrated dependency ${definition.id}: ${key}`,
            })
        )
      );
    if (
      result?.status !== "migrated" &&
      !(stub && result?.status === "needs-update")
    ) {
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
const localizedKey = (item: { key: string; locale: string }) =>
  entryIdentity(item.key, item.locale);
export const contentMigrationNames = [
  "assets",
  "articles",
  "article-publications",
  "pages",
  "page-publications",
  "navigation",
  "announcements",
] as const;

export const inlineContentMigrationNames = [
  "assets",
  "articles",
  "pages",
  "navigation",
  "announcements",
] as const;

/** Each source is an entity collection; SDK dependencies resolve native identities. */
export const makeContentRegistry = (
  profile: ContentProfile,
  destination: ContentDestination<Tracking>,
  store: Layer.Layer<MigrationStore, MigrationStoreError>,
  assetVersions: Readonly<Record<string, string>>,
  commerce?: CommerceContentMigrations
) =>
  Effect.gen(function* () {
    // Corrections reapply the profile through the same tracked native identities.
    const group = "cms-content";
    const revision = destination.inlinePublication
      ? `cms-inline-v2:${destination.inlinePublication}:${hash(profile.model)}`
      : `cms-content-v4:${hash(profile)}`;
    const linkRevision = destination.linksByPath
      ? `${revision}:${hash(profile.entries.map(({ key, locale, path }) => [key, locale, path]))}`
      : revision;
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
    const orderedEntries = defaultLocaleFirst(profile.entries);
    const articleItems = orderedEntries.filter(
      (entry): entry is ContentArticle => entry.type === "article"
    );
    const pageItems = orderedEntries.filter(
      (entry): entry is ContentPage => entry.type === "page"
    );
    const entryIdFor = (
      entry: ContentEntry,
      definition: AnySelfContainedMigrationDefinition
    ) =>
      entry.locale === profile.model.defaultLocale
        ? Effect.succeed(undefined)
        : nativeId(
            definition,
            entryIdentity(entry.key, profile.model.defaultLocale)
          );
    const AssetSource = Schema.Struct({
      ...ContentAsset.fields,
      sourceVersion: Schema.String,
    });
    const assets = yield* makeJsonMigration({
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (asset, _lookup, previous, journal) =>
          destination.write(
            { key: asset.key, phase: "assets", sourceKey: asset.key },
            profile,
            previous,
            undefined,
            journal
          ),
      },
      group,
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
    const articles: AnySelfContainedMigrationDefinition =
      yield* makeJsonMigration({
        dependencies: [assets],
        destination: {
          entity: ContentResource,
          reference: (resource) => resource,
          write: (article, _lookup, previous, journal) =>
            Effect.gen(function* () {
              const imageIds = yield* resolveAssets(
                article.imageKey ? [article.imageKey] : []
              );
              const entryId = yield* entryIdFor(article, articles);
              return yield* destination.write(
                {
                  key: entryIdentity(article.key, article.locale),
                  locale: article.locale,
                  phase: "content",
                  sourceKey: article.key,
                },
                profile,
                previous,
                { assets: imageIds, categories: {}, entry: entryId },
                journal
              );
            }),
        },
        group,
        id: `${prefix}articles`,
        input: {
          items: articleItems,
          key: localizedKey,
          schema: ContentArticle,
        },
        revision,
        store: projectStore,
      });
    const Publication = Schema.Struct({
      key: Schema.NonEmptyString,
      locale: Schema.String,
      published: Schema.Boolean,
      sourceKey: Schema.String,
    });
    const publicationKey = (key: string, locale: string) =>
      `${entryIdentity(key, locale)}@${destination.publicationTarget ?? "site"}`;
    const publication = (
      kind: "article" | "page",
      definition: AnySelfContainedMigrationDefinition,
      items: readonly ContentEntry[],
      prerequisites: readonly AnySelfContainedMigrationDefinition[] = []
    ) =>
      makeJsonMigration({
        dependencies: [definition, ...prerequisites],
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
          items: items.map((item) => ({
            key: publicationKey(item.key, item.locale),
            locale: item.locale,
            published: item.published,
            sourceKey: item.key,
          })),
          key: (item) => item.key,
          schema: Publication,
        },
        revision,
        store: projectStore,
      });
    const articlePublications = destination.inlinePublication
      ? undefined
      : yield* publication("article", articles, articleItems);
    const { pageStub } = destination;
    const articleKeys = new Set(articleItems.map(localizedKey));
    const resolveLinks = (
      links: readonly ContentLink[],
      locale: string,
      pageDefinition: AnySelfContainedMigrationDefinition,
      pageKey?: string,
      known: Readonly<Record<string, string>> = {}
    ) =>
      Effect.gen(function* () {
        const ids: Record<string, string> = {};
        if (!destination.inlinePublication || destination.linksByPath) {
          return ids;
        }
        const targets = new Set(
          links.flatMap((link) => ("entryKey" in link ? [link.entryKey] : []))
        );
        // A failed item can overwrite its own stub state. Resolve self last so
        // the destination can journal that ID before another write can fail.
        if (pageKey && targets.delete(pageKey)) {
          targets.add(pageKey);
        }
        for (const target of targets) {
          const found = known[target];
          if (found && Object.hasOwn(known, target)) {
            ids[target] = found;
            continue;
          }
          const key = entryIdentity(target, locale);
          ids[target] = articleKeys.has(key)
            ? yield* nativeId(articles, key)
            : yield* nativeId(pageDefinition, key, !!pageKey && !!pageStub);
        }
        return ids;
      });
    const pages: AnySelfContainedMigrationDefinition = yield* makeJsonMigration(
      {
        dependencies: [
          assets,
          articlePublications ?? articles,
          ...(commerce ? [commerce.categories] : []),
        ],
        destination: {
          entity: ContentResource,
          reference: (resource) => resource,
          write: (page, _lookup, previous, journal) =>
            Effect.gen(function* () {
              const imageIds = yield* resolveAssets(
                page.blocks.flatMap((block) =>
                  block.type === "hero" && block.imageKey
                    ? [block.imageKey]
                    : []
                )
              );
              const articleIds: Record<string, string> = {};
              const categoryIds: Record<string, string> = {};
              for (const block of page.blocks) {
                if (block.type === "featured-articles") {
                  for (const key of block.articleKeys) {
                    articleIds[key] = yield* nativeId(
                      articlePublications ?? articles,
                      articlePublications
                        ? publicationKey(key, page.locale)
                        : entryIdentity(key, page.locale)
                    );
                  }
                }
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
              const entryId = yield* entryIdFor(page, pages);
              const links = yield* resolveLinks(
                page.blocks.flatMap((block) =>
                  block.type === "hero" ? (block.links ?? []) : []
                ),
                page.locale,
                pages,
                page.key,
                articleIds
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
                {
                  ...(Object.keys(articleIds).length
                    ? { articles: articleIds }
                    : {}),
                  assets: imageIds,
                  categories: categoryIds,
                  entry: entryId,
                  ...(destination.inlinePublication ? { links } : {}),
                },
                journal
              );
            }),
        },
        group,
        id: `${prefix}pages`,
        ...(pageStub
          ? {
              stub: (key: string, previous: MigrationItemState | null) =>
                pageStub(key, profile, previous),
            }
          : {}),
        input: {
          items: pageItems,
          key: localizedKey,
          schema: ContentPage,
        },
        revision: linkRevision,
        store: projectStore,
      }
    );
    const pagePublications = articlePublications
      ? yield* publication("page", pages, pageItems, [articlePublications])
      : undefined;
    const linkDependencies = [
      articlePublications ?? articles,
      pagePublications ?? pages,
    ];
    const menus = defaultLocaleFirst(profile.navigation);
    const navigation = yield* makeJsonMigration({
      dependencies: linkDependencies,
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (menu, _lookup, previous, journal) =>
          destination.write(
            {
              key: entryIdentity(menu.key, menu.locale),
              locale: menu.locale,
              phase: "navigation",
              sourceKey: menu.key,
            },
            profile,
            previous,
            undefined,
            journal
          ),
      },
      group,
      id: `${prefix}navigation`,
      input: {
        items: menus,
        key: localizedKey,
        schema: ContentNavigation,
      },
      revision: destination.inlinePublication
        ? `${revision}:${hash(profile.entries.map(({ key, path }) => [key, path]))}`
        : `${revision}:${destination.publicationTarget ?? ""}`,
      store: projectStore,
    });
    const announcements = yield* makeJsonMigration({
      dependencies: linkDependencies,
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (item, _lookup, previous, journal) =>
          Effect.gen(function* () {
            const links = yield* resolveLinks([item.link], item.locale, pages);
            return yield* destination.write(
              {
                key: localizedKey(item),
                locale: item.locale,
                phase: "announcements",
                sourceKey: item.key,
              },
              profile,
              previous,
              destination.inlinePublication
                ? { assets: {}, categories: {}, links }
                : undefined,
              journal
            );
          }),
      },
      group,
      id: `${prefix}announcements`,
      input: {
        items: defaultLocaleFirst(profile.announcements),
        key: localizedKey,
        schema: ContentAnnouncement,
      },
      revision: `${linkRevision}:${destination.publicationTarget ?? ""}`,
      store: projectStore,
    });
    return MigrationDefinitionRegistry.make({
      definitions: [
        ...(commerce?.definitions ?? []),
        assets,
        articles,
        ...(articlePublications ? [articlePublications] : []),
        pages,
        ...(pagePublications ? [pagePublications] : []),
        navigation,
        announcements,
      ],
    });
  });
