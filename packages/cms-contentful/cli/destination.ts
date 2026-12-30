import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import nodePath from "node:path";
import { isDeepStrictEqual } from "node:util";

import type { ContentLink, ContentProfile, RichText } from "@repo/cms-core";
import type { ContentDestination } from "@repo/cms-core/migrations";
import {
  assetPath,
  entryIdentity,
  linkPath,
  requiredItem,
} from "@repo/cms-core/profile";
import { Clock, Effect, Schema } from "effect";
import {
  DestinationChangeDescriptor,
  DestinationError,
  DestinationJournalExtension,
  Tracking,
} from "migrate-sdk";
import { z } from "zod";

import type { Management, Resource } from "./management";

const reference = (id: string, linkType = "Entry") => ({
  sys: { id, linkType, type: "Link" },
});
const document = (value: RichText) => ({
  content: value.map((block) => ({
    content: block.children.map((span) => ({
      data: {},
      marks: (span.marks ?? []).map((type) => ({ type })),
      nodeType: "text",
      value: span.text,
    })),
    data: {},
    nodeType:
      block.type === "heading" ? `heading-${block.level ?? 2}` : "paragraph",
  })),
  data: {},
  nodeType: "document",
});
type TargetLink = { href: string; title: string; description?: string };
type Menu = { items: (TargetLink & { children?: TargetLink[] })[] };
interface EditorialFields {
  title?: string;
  actions?: ReturnType<typeof reference>[];
  articles?: ReturnType<typeof reference>[];
  label?: string;
  internalContent?: ReturnType<typeof reference>;
  externalUrl?: string;
  limit?: number;
  productCategory?: string;
  body?: ReturnType<typeof document>;
  brandName?: string;
  components?: ReturnType<typeof reference>[];
  description?: string;
  enabled?: boolean;
  file?: {
    contentType: string;
    fileName: string;
    upload?: string;
    uploadFrom?: ReturnType<typeof reference>;
  };
  footer?: Menu;
  footerDescription?: string;
  image?: ReturnType<typeof reference>;
  action?: ReturnType<typeof reference>;
  menu?: Menu;
  message?: string;
  path?: string;
  summary?: string;
  tagline?: string;
}
const fieldsFor = (locale: string, values: EditorialFields) =>
  Object.fromEntries(
    Object.entries<EditorialFields[keyof EditorialFields]>({ ...values })
      .filter(([, v]) => v !== undefined)
      .map(([key, v]) => [key, { [locale]: v }])
  );

function linkFor(profile: ContentProfile, locale: string) {
  return (link: ContentLink & { description?: string }) => ({
    ...(link.description ? { description: link.description } : {}),
    href: linkPath(profile, link, locale),
    title: link.label,
  });
}
const processed = z.object({ file: z.record(z.object({ url: z.string() })) });

const change = DestinationChangeDescriptor.make(
  "contentful-resource-change@v1",
  Schema.Struct({ operation: Schema.String, path: Schema.String })
);

const failure = (cause: unknown) =>
  new DestinationError({
    cause,
    message:
      cause instanceof Error ? cause.message : "Contentful import failed",
  });
const request = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ catch: failure, try: run });
const record = (operation: string, path: string) =>
  Tracking.recordChange(change, { operation, path }).pipe(
    Effect.mapError(failure)
  );

// Child entries are owned by their source item. Keep their IDs in that item's
// journal so later commands and retries can reuse acknowledged creates.
const resources = DestinationJournalExtension.make(
  "contentful-resources@v1",
  Schema.Record(Schema.String, Schema.NonEmptyString)
);
type Resources = Record<string, string>;
const rememberResources = (ids: Resources) =>
  Tracking.setExtension(resources, ids).pipe(Effect.mapError(failure));
const existingResource = Effect.fn("Contentful.existingResource")(function* (
  client: Management,
  path: string
) {
  const item = yield* request(async () => await client.get(path));
  if (!item) {
    return yield* new DestinationError({
      message: `Missing tracked Contentful resource ${path}`,
    });
  }
  return item;
});

const publish = Effect.fn("Contentful.publish")(function* (
  client: Management,
  path: string,
  item: Resource
) {
  if (yield* request(async () => await client.publish(path, item))) {
    yield* record("publish", path);
  }
});

const importAsset = Effect.fn("Contentful.importAsset")(function* (
  client: Management,
  directory: string,
  profile: ContentProfile,
  key: string,
  draftOnly: boolean,
  ids: Resources
) {
  const asset = requiredItem(profile.assets, (a) => a.key === key, key);
  const locale = profile.model.defaultLocale;
  const source = assetPath(directory, asset.source);
  const remote = /^https?:\/\//u.test(source);
  const bytes = remote
    ? undefined
    : yield* request(async () => await readFile(source));
  const revision = createHash("sha256")
    .update(bytes ?? source)
    .update(JSON.stringify(asset.alt))
    .digest("hex");
  let item = ids.root
    ? yield* existingResource(client, `/assets/${ids.root}`)
    : undefined;
  if (!item || ids.revision !== revision) {
    const fileName = nodePath.basename(
      remote ? new URL(source).pathname : source
    );
    const mime = new Map([
      ["jpg", "image/jpeg"],
      ["jpeg", "image/jpeg"],
      ["png", "image/png"],
      ["webp", "image/webp"],
      ["gif", "image/gif"],
    ]);
    const contentType = mime.get(
      fileName.split(".").at(-1)?.toLowerCase() ?? ""
    );
    if (!contentType) {
      return yield* new DestinationError({
        message: "Use a JPEG, PNG, WebP or GIF asset URL.",
      });
    }
    const reusableUpload =
      bytes !== undefined &&
      ids.uploadRevision === revision &&
      ids.uploadExpiresAt !== undefined &&
      Date.parse(ids.uploadExpiresAt) > (yield* Clock.currentTimeMillis);
    let upload = reusableUpload ? ids.upload : undefined;
    if (bytes && !upload) {
      const { id, expiresAt } = yield* request(
        async () => await client.upload(bytes)
      );
      yield* record("upload", `/uploads/${id}`);
      yield* rememberResources({
        ...ids,
        upload: id,
        uploadExpiresAt: expiresAt,
        uploadRevision: revision,
      });
      upload = id;
    }
    const fields = fieldsFor(locale, {
      description: asset.alt[locale],
      file: {
        contentType,
        fileName,
        ...(upload
          ? { uploadFrom: reference(upload, "Upload") }
          : { upload: source }),
      },
      title: key,
    });
    const current = item;
    item = current
      ? yield* request(
          async () =>
            await client.put(`/assets/${current.sys.id}`, { fields }, current)
        )
      : yield* request(async () => await client.create("assets", { fields }));
    yield* record(current ? "update" : "create", `/assets/${item.sys.id}`);
    yield* rememberResources({ revision, root: item.sys.id });
  }
  const endpoint = `/assets/${item.sys.id}`;
  if (!processed.safeParse(item.fields).success) {
    yield* request(async () => {
      await client.processFile(endpoint, locale);
    });
    yield* record("process", endpoint);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      yield* Effect.sleep("1 second");
      item = yield* request(async () => await client.get(endpoint));
      if (processed.safeParse(item?.fields).success) {
        break;
      }
    }
  }
  if (!item || !processed.safeParse(item.fields).success) {
    return yield* new DestinationError({
      message: `Asset processing incomplete for ${key}`,
    });
  }
  if (!draftOnly) {
    yield* publish(client, endpoint, item);
  }
  return { id: item.sys.id, key };
});

export function contentfulDestination(
  client: Management,
  directory: string,
  draftOnly = false
): ContentDestination<Tracking> {
  return {
    inlinePublication: draftOnly ? "draft" : "publish",
    pageStub: (key, profile, previous) =>
      Effect.gen(function* () {
        const recovered = yield* resources
          .read(previous?.journal)
          .pipe(Effect.mapError(failure));
        const tracked =
          previous && "trackingRecord" in previous
            ? previous.trackingRecord?.id
            : undefined;
        const id = z.string().optional().parse(tracked) ?? recovered?.root;
        if (id) {
          return { id, key };
        }
        const page = requiredItem(
          profile.entries,
          (e) => e.type === "page" && entryIdentity(e.key, e.locale) === key,
          key
        );
        const fields = fieldsFor(page.locale, { title: page.title });
        const draft = yield* request(
          async () => await client.create("entries", { fields }, "landingPage")
        );
        yield* record("create", `/entries/${draft.sys.id}`);
        return { id: draft.sys.id, key };
      }),
    target: client.target,
    write: (task, profile, previous, dependencies, journal) =>
      Effect.gen(function* () {
        if (profile.model.locales.length !== 1) {
          return yield* new DestinationError({
            message: "Contentful imports currently require a single locale.",
          });
        }
        const { key, sourceKey } = task;
        let ids = {
          ...(yield* resources.read(journal).pipe(Effect.mapError(failure))),
        };
        if (previous) {
          ids = { ...ids, root: previous.id };
        }
        if (task.phase === "assets") {
          return yield* importAsset(
            client,
            directory,
            profile,
            sourceKey,
            draftOnly,
            ids
          );
        }
        const { locale } = task;
        const selfId = dependencies?.links?.[sourceKey];
        if (task.phase === "content" && selfId && !ids.root) {
          ids = { ...ids, root: selfId };
          yield* rememberResources(ids);
        }
        const entryFor = (name: string) =>
          requiredItem(
            profile.entries,
            (entry) => entry.key === name && entry.locale === locale,
            name
          );
        const entry =
          task.phase === "content" ? entryFor(sourceKey) : undefined;
        const shouldPublish = !draftOnly && (entry?.published ?? true);
        const save = Effect.fn("Contentful.save")(function* (
          type: string,
          slot: string,
          values: EditorialFields
        ) {
          const fields = fieldsFor(locale, values);
          const id = ids[slot];
          let saved: Resource;
          if (id) {
            const path = `/entries/${id}`;
            const existing = yield* existingResource(client, path);
            if (existing.sys.contentType?.sys.id !== type) {
              return yield* new DestinationError({
                message: `Incompatible entry ${id}`,
              });
            }
            saved = existing;
            if (!isDeepStrictEqual(existing.fields, fields)) {
              saved = yield* request(
                async () => await client.put(path, { fields }, existing)
              );
              yield* record("update", path);
            }
          } else {
            saved = yield* request(
              async () => await client.create("entries", { fields }, type)
            );
            ids = { ...ids, [slot]: saved.sys.id };
            yield* record("create", `/entries/${saved.sys.id}`);
            yield* rememberResources(ids);
          }
          if (shouldPublish) {
            yield* publish(client, `/entries/${saved.sys.id}`, saved);
          }
          return { id: saved.sys.id, key };
        });
        const saveAction = Effect.fn("Contentful.saveAction")(function* (
          action: ContentLink,
          id: string
        ) {
          const fields: EditorialFields = { label: action.label };
          if ("entryKey" in action) {
            const target = dependencies?.links?.[action.entryKey];
            if (!target) {
              return yield* new DestinationError({
                message: `Missing linked entry ${action.entryKey}`,
              });
            }
            fields.internalContent = reference(target);
          } else {
            fields.externalUrl = action.url;
          }
          const saved = yield* save("callToAction", id, fields);
          return reference(saved.id);
        });
        const link = linkFor(profile, locale);
        if (task.phase === "navigation") {
          const menu = requiredItem(
            profile.navigation,
            (n) => n.locale === locale,
            key
          );
          const mapItem = (item: (typeof menu.items)[number]) => ({
            ...link(item.link),
            ...(item.children ? { children: item.children.map(link) } : {}),
          });
          return yield* save("navigation", "root", {
            brandName: menu.brandName,
            footer: { items: (menu.footerItems ?? []).map(mapItem) },
            footerDescription: menu.footerDescription,
            menu: { items: menu.items.map(mapItem) },
            title: "Main",
          });
        }
        if (task.phase === "announcements") {
          const announcement = requiredItem(
            profile.announcements,
            (a) => a.locale === locale,
            key
          );
          return yield* save("announcement", "root", {
            action: yield* saveAction(announcement.link, "action"),
            enabled: announcement.enabled,
            message: announcement.message,
            title: sourceKey,
          });
        }
        if (!entry) {
          return yield* new DestinationError({
            message: `Unexpected Contentful task for ${key}`,
          });
        }
        const image = (imageKey?: string) =>
          imageKey
            ? reference(
                z.string().parse(dependencies?.assets[imageKey]),
                "Asset"
              )
            : undefined;
        const common = { path: entry.path, title: entry.title };
        if (entry.type === "article") {
          return yield* save("article", "root", {
            ...common,
            body: document(entry.body),
            image: image(entry.imageKey),
            summary: entry.summary,
          });
        }
        const components = [];
        for (const block of entry.blocks) {
          const slot = `block/${block.type}/${block.key}`;
          const body = block.body ? document(block.body) : undefined;
          let child;
          switch (block.type) {
            case "hero": {
              const actions = [];
              for (const [index, action] of (block.links ?? []).entries()) {
                actions.push(
                  yield* saveAction(action, `${slot}/action/${index}`)
                );
              }
              child = yield* save("hero", slot, {
                actions,
                body,
                image: image(block.imageKey),
                tagline: block.tagline,
                title: block.title,
              });
              break;
            }
            case "rich-text": {
              child = yield* save("richTextBlock", slot, {
                body,
                title: block.key,
              });
              break;
            }
            case "latest-articles": {
              return yield* new DestinationError({
                message:
                  "Latest articles are unavailable in this Contentful model.",
              });
            }
            case "featured-articles": {
              const articles = block.articleKeys.map((article) =>
                reference(
                  z.string().min(1).parse(dependencies?.articles?.[article])
                )
              );
              child = yield* save("featuredArticles", slot, {
                articles,
                body,
                title: block.title,
              });
              break;
            }
            case "product-collection": {
              const productCategory = block.categoryKey
                ? z
                    .string()
                    .min(1)
                    .parse(dependencies?.categories[block.categoryKey])
                : undefined;
              child = yield* save("dynamicProductCollection", slot, {
                body,
                limit: block.limit,
                productCategory,
                title: block.title,
              });
              break;
            }
            default: {
              return block satisfies never;
            }
          }
          components.push(reference(child.id));
        }
        return yield* save("landingPage", "root", { ...common, components });
      }),
  };
}
