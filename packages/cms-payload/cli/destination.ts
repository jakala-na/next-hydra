import { createHash } from "node:crypto";

import type { ContentLink, ContentNavigation } from "@repo/cms-core";
import type { ContentDestination } from "@repo/cms-core/migrations";
import { assetPath, linkPath, requiredItem } from "@repo/cms-core/profile";
import { locales } from "@repo/i18n/config";
import { Effect, Schema } from "effect";
import {
  DestinationChangeDescriptor,
  DestinationError,
  Tracking,
} from "migrate-sdk";
import type { Payload, Where } from "payload";
import { createPayloadRequest } from "payload";
import { resolveURLUploadInput } from "payload/internal";

import { offlineWriteContext } from "../client";
import { entryData } from "./profile";

const change = DestinationChangeDescriptor.make(
  "payload-write@v1",
  Schema.Struct({
    collection: Schema.String,
    id: Schema.Int,
    locale: Schema.String,
  })
);
const failure = (cause: unknown) =>
  new DestinationError({
    message: cause instanceof Error ? cause.message : "Payload import failed",
  });
const request = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: failure });
const record = (collection: string, id: number, locale: string) =>
  Tracking.recordChange(change, { collection, id, locale }).pipe(
    Effect.mapError(failure)
  );
const localeFor = (code: string) =>
  requiredItem(
    locales,
    (locale) => locale === code,
    `installed locale ${code}`
  );

export function payloadDestination(
  cms: Payload,
  directory: string,
  database: string,
  tenant?: number
): ContentDestination<Tracking> {
  const url = new URL(database);
  const ownership = tenant === undefined ? {} : { tenant };
  const filter: Where =
    tenant === undefined ? {} : { tenant: { equals: tenant } };
  const target = `payload-${createHash("sha256")
    .update(
      JSON.stringify([url.host, url.pathname, url.searchParams.get("schema")])
    )
    .digest("hex")
    .slice(0, 24)}${tenant === undefined ? "" : `-tenant-${tenant}`}`;
  return {
    target,
    inlinePublication: "publish",
    linksByPath: true,
    write: (task, profile, previous, dependencies) =>
      Effect.gen(function* () {
        const { key } = task;
        const sourceKey = [tenant, profile.model.key, task.sourceKey]
          .filter((part) => part !== undefined)
          .join(":");
        // Offline imports expire the storefront once via --revalidate.
        const access = {
          context: offlineWriteContext(),
          overrideAccess: true,
          depth: 0,
        } as const;
        if (task.phase === "assets") {
          const asset = requiredItem(
            profile.assets,
            (item) => item.key === task.sourceKey,
            "asset"
          );
          const locale = localeFor(profile.model.defaultLocale);
          const source = assetPath(directory, asset.source);
          const media = yield* request(async () => {
            const existing = await cms.find({
              ...access,
              collection: "media",
              where: { ...filter, sourceKey: { equals: sourceKey } },
              limit: 1,
            });
            const id = existing.docs[0]?.id;
            if (previous && String(id) !== previous.id) {
              throw new Error(`Missing tracked media ${sourceKey}`);
            }
            const upload = /^https?:\/\//u.test(source)
              ? {
                  file: await resolveURLUploadInput({
                    slug: "media",
                    input: { source: "externalURL", url: source },
                    req: await createPayloadRequest({ payload: cms }),
                    requireAllowList: false,
                  }),
                }
              : { filePath: source };
            const alt = asset.alt[locale];
            if (!alt) {
              throw new Error("Missing default image alternative");
            }
            const options = {
              ...access,
              ...upload,
              collection: "media" as const,
              locale,
              data: { ...ownership, sourceKey, alt },
            };
            return id === undefined
              ? await cms.create(options)
              : await cms.update({ ...options, id });
          });
          yield* record("media", media.id, locale);
          for (const code of profile.model.locales) {
            if (code !== locale && asset.alt[code]) {
              yield* request(
                async () =>
                  await cms.update({
                    ...access,
                    collection: "media",
                    id: media.id,
                    locale: localeFor(code),
                    data: { alt: asset.alt[code] },
                  })
              );
              yield* record("media", media.id, code);
            }
          }
          return { id: String(media.id), key };
        }
        const locale = localeFor(task.locale);
        if (task.phase === "content") {
          if (!dependencies) {
            return yield* failure(new Error("Missing entry dependencies"));
          }
          const page = yield* request(async () => {
            const entry = requiredItem(
              profile.entries,
              (row) => row.key === task.sourceKey && row.locale === locale,
              "entry"
            );
            const data = entryData(entry, profile, dependencies);
            const { docs } = await cms.find({
              ...access,
              collection: "pages",
              locale,
              draft: true,
              where: {
                ...filter,
                or: [
                  { sourceKey: { equals: sourceKey } },
                  { slug: { equals: data.slug } },
                ],
              },
              limit: 2,
            });
            const [existing] = docs;
            const tracked = dependencies.entry ?? previous?.id;
            if (
              docs.length > 1 ||
              (tracked && String(existing?.id) !== tracked) ||
              (existing &&
                (existing.kind !== data.kind ||
                  existing.sourceKey !== sourceKey))
            ) {
              throw new Error(
                `Conflicting Payload identity or route for ${sourceKey}`
              );
            }
            const options = {
              ...access,
              collection: "pages" as const,
              locale,
              data: { ...data, ...ownership, sourceKey },
            };
            return existing
              ? await cms.update({ ...options, id: existing.id })
              : await cms.create(options);
          });
          yield* record("pages", page.id, locale);
          return { id: String(page.id), key };
        }
        if (task.phase === "publication") {
          return yield* failure(new Error("Payload publishes entries inline"));
        }
        const site = yield* request(async () => {
          const { docs } = await cms.find({
            ...access,
            collection: "site-settings",
            locale,
            where: { ...filter, name: { equals: "site" } },
            limit: 1,
          });
          const [existing] = docs;
          const link = (item: ContentLink) => ({
            title: item.label,
            href: linkPath(profile, item, locale),
          });
          const menu = (items: ContentNavigation["items"]) =>
            items.map((item) => ({
              ...link(item.link),
              children:
                item.children?.map((child) => ({
                  ...link(child),
                  description: child.description,
                })) ?? [],
            }));
          const navigation = profile.navigation.find(
            (item) => item.locale === locale
          );
          const announcement = profile.announcements.find(
            (item) => item.locale === locale
          );
          const data = {
            ...ownership,
            name: "site",
            brandName: navigation?.brandName ?? existing?.brandName ?? "Home",
            _status: "published" as const,
            ...(task.phase === "navigation" && navigation
              ? {
                  navigation: menu(navigation.items),
                  ...(navigation.footerDescription === undefined
                    ? {}
                    : { footerDescription: navigation.footerDescription }),
                  ...(navigation.footerItems
                    ? { footerItems: menu(navigation.footerItems) }
                    : {}),
                }
              : {}),
            ...(task.phase === "announcements" && announcement
              ? {
                  announcement: {
                    enabled: announcement.enabled,
                    message: announcement.message,
                    linkLabel: announcement.link.label,
                    linkUrl: link(announcement.link).href,
                  },
                }
              : {}),
          };
          const options = {
            ...access,
            collection: "site-settings" as const,
            locale,
            data,
          };
          return existing
            ? await cms.update({ ...options, id: existing.id })
            : await cms.create(options);
        });
        yield* record("site-settings", site.id, locale);
        return { id: String(site.id), key };
      }),
  };
}
