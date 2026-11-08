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
  ContentModel,
  ContentAsset,
  ContentArticle,
  ContentPage,
  ContentNavigation,
  ContentAnnouncement,
} from "./model";
import type { ContentProfile, ContentDependencies } from "./model";
import { entryIdentity } from "./profile";

/** Private provider operations, not migration source records. */
export interface ContentTask {
  readonly key: string;
  readonly phase:
    | "model"
    | "assets"
    | "content"
    | "navigation"
    | "announcements"
    | "publication";
  readonly sourceKey: string;
  readonly locale?: string;
}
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
              message:
                "Cannot read migrated dependency " + definition.id + ": " + key,
            })
        )
      );
    if (result?.status !== "migrated")
      return yield* new DestinationError({
        message: "Dependency has not migrated: " + definition.id + "/" + key,
      });
    return (yield* Schema.decodeUnknownEffect(
      Schema.Struct({ id: Schema.NonEmptyString })
    )(result.trackingRecord).pipe(
      Effect.mapError(
        () =>
          new DestinationError({
            message: "Invalid migrated identity: " + definition.id + "/" + key,
          })
      )
    )).id;
  });
export const contentMigrationNames = [
  "content-types",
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
    const revision = "cms-content-v2:" + hash(profile.model);
    // Native links contain routes and localized image alt text, not just source keys.
    const contentRevision =
      revision +
      ":" +
      hash({
        routes: profile.entries.map(({ key, locale, path }) => ({
          key,
          locale,
          path,
        })),
        images: profile.assets.map(({ key, alt }) => ({ key, alt })),
      });
    const prefix =
      profile.model.key + "-cms-" + hash(destination.target).slice(0, 10) + "-";
    const projectStore = commerce?.store ?? store;
    const operation = (
      phase: ContentTask["phase"],
      key: string,
      sourceKey: string,
      locale?: string
    ): ContentTask => ({
      phase,
      key,
      sourceKey,
      ...(locale ? { locale } : {}),
    });
    const models = yield* makeJsonMigration({
      id: prefix + "content-types",
      group: "cms-content",
      store: projectStore,
      revision,
      input: {
        schema: ContentModel,
        items: [profile.model],
        key: (model) => model.key,
      },
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (model, _lookup, previous) =>
          destination.write(
            operation("model", model.key, model.key),
            profile,
            previous
          ),
      },
    });
    const AssetSource = Schema.Struct({
      ...ContentAsset.fields,
      sourceVersion: Schema.String,
    });
    const assets = yield* makeJsonMigration({
      id: prefix + "assets",
      group: "cms-content",
      store: projectStore,
      revision: revision + ":" + (destination.publicationTarget ?? ""),
      dependencies: [models],
      input: {
        schema: AssetSource,
        items: profile.assets.map((asset) => ({
          ...asset,
          sourceVersion: assetVersions[asset.key] ?? asset.source,
        })),
        key: (asset) => asset.key,
      },
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (asset, _lookup, previous) =>
          destination.write(
            operation("assets", asset.key, asset.key),
            profile,
            previous
          ),
      },
    });
    const resolveAssets = (keys: readonly string[]) =>
      Effect.gen(function* () {
        const rows = yield* Effect.forEach([...new Set(keys)], (key) =>
          nativeId(assets, key).pipe(Effect.map((id) => [key, id] as const))
        );
        return Object.fromEntries(rows);
      });
    const orderedEntries = [...profile.entries].sort(
      (a, b) =>
        Number(b.locale === profile.model.defaultLocale) -
        Number(a.locale === profile.model.defaultLocale)
    );
    const articles = yield* makeJsonMigration({
      id: prefix + "articles",
      group: "cms-content",
      store: projectStore,
      revision: contentRevision,
      dependencies: [models, assets],
      input: {
        schema: ContentArticle,
        items: orderedEntries.filter(
          (entry): entry is typeof ContentArticle.Type =>
            entry.type === "article"
        ),
        key: (entry) => entryIdentity(entry.key, entry.locale),
      },
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (article, _lookup, previous) =>
          Effect.gen(function* () {
            const imageIds = yield* resolveAssets(
              article.imageKey ? [article.imageKey] : []
            );
            return yield* destination.write(
              operation(
                "content",
                entryIdentity(article.key, article.locale),
                article.key,
                article.locale
              ),
              profile,
              previous,
              { assets: imageIds, categories: {} }
            );
          }),
      },
    });
    const pages = yield* makeJsonMigration({
      id: prefix + "pages",
      group: "cms-content",
      store: projectStore,
      revision: contentRevision,
      dependencies: [
        models,
        assets,
        articles,
        ...(commerce ? [commerce.categories] : []),
      ],
      input: {
        schema: ContentPage,
        items: orderedEntries.filter(
          (entry): entry is typeof ContentPage.Type => entry.type === "page"
        ),
        key: (entry) => entryIdentity(entry.key, entry.locale),
      },
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (page, _lookup, previous) =>
          Effect.gen(function* () {
            const imageIds = yield* resolveAssets(
              page.blocks.flatMap((block) =>
                block.type === "hero" && block.imageKey ? [block.imageKey] : []
              )
            );
            const categoryIds: Record<string, string> = {};
            for (const block of page.blocks)
              if (block.type === "product-collection") {
                if (!commerce)
                  return yield* new DestinationError({
                    message:
                      "Supply the commerce source directory for category migration dependencies.",
                  });
                categoryIds[block.categoryKey] = yield* nativeId(
                  commerce.categories,
                  block.categoryKey
                );
              }
            return yield* destination.write(
              operation(
                "content",
                entryIdentity(page.key, page.locale),
                page.key,
                page.locale
              ),
              profile,
              previous,
              { assets: imageIds, categories: categoryIds }
            );
          }),
      },
    });
    const menus = [...profile.navigation].sort(
      (a, b) =>
        Number(b.locale === profile.model.defaultLocale) -
        Number(a.locale === profile.model.defaultLocale)
    );
    const navigation = yield* makeJsonMigration({
      id: prefix + "navigation",
      group: "cms-content",
      store: projectStore,
      revision: contentRevision + ":" + (destination.publicationTarget ?? ""),
      dependencies: [articles, pages],
      input: {
        schema: ContentNavigation,
        items: menus,
        key: (menu) => entryIdentity(menu.key, menu.locale),
      },
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (menu, _lookup, previous) =>
          destination.write(
            operation(
              "navigation",
              entryIdentity(menu.key, menu.locale),
              menu.key,
              menu.locale
            ),
            profile,
            previous
          ),
      },
    });
    const announcements = yield* makeJsonMigration({
      id: prefix + "announcements",
      group: "cms-content",
      store: projectStore,
      revision: contentRevision + ":" + (destination.publicationTarget ?? ""),
      dependencies: [articles, pages],
      input: {
        schema: ContentAnnouncement,
        items: [...profile.announcements].sort(
          (a, b) =>
            Number(b.locale === profile.model.defaultLocale) -
            Number(a.locale === profile.model.defaultLocale)
        ),
        key: (item) => entryIdentity(item.key, item.locale),
      },
      destination: {
        entity: ContentResource,
        reference: (resource) => resource,
        write: (item, _lookup, previous) =>
          destination.write(
            operation(
              "announcements",
              entryIdentity(item.key, item.locale),
              item.key,
              item.locale
            ),
            profile,
            previous
          ),
      },
    });
    const Publication = Schema.Struct({
      key: Schema.NonEmptyString,
      sourceKey: Schema.String,
      locale: Schema.String,
      published: Schema.Boolean,
      contentVersion: Schema.String,
    });
    const publications = [];
    for (const [kind, definition] of [
      ["article", articles],
      ["page", pages],
    ] as const) {
      const publication = yield* makeJsonMigration({
        id: prefix + kind + "-publications",
        group: "cms-content",
        store: projectStore,
        revision: contentRevision,
        dependencies: [definition, navigation, announcements],
        input: {
          schema: Publication,
          items: orderedEntries
            .filter((entry) => entry.type === kind)
            .map((entry) => ({
              key:
                entryIdentity(entry.key, entry.locale) +
                "@" +
                (destination.publicationTarget ?? "site"),
              sourceKey: entry.key,
              locale: entry.locale,
              published: entry.published,
              contentVersion: hash(entry),
            })),
          key: (item) => item.key,
        },
        destination: {
          entity: ContentResource,
          reference: (resource) => resource,
          write: (item, _lookup, previous) =>
            destination.write(
              operation("publication", item.key, item.sourceKey, item.locale),
              profile,
              previous
            ),
        },
      });
      publications.push(publication);
    }
    return MigrationDefinitionRegistry.make({
      definitions: [
        ...(commerce?.definitions ?? []),
        models,
        assets,
        articles,
        pages,
        navigation,
        announcements,
        ...publications,
      ],
    });
  });
