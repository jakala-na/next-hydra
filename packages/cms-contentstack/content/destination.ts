import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

import { getContentstackEndpoint } from "@contentstack/utils";
import { installedContentModel } from "@repo/cms-core";
import type {
  ContentProfile,
  ContentEntry,
  ContentLink,
  ContentPage,
  ContentDependencies,
} from "@repo/cms-core";
import type { ContentDestination } from "@repo/cms-core/migrations";
import {
  assetPath,
  imageAlt,
  linkPath,
  requiredItem,
} from "@repo/cms-core/profile";
import { Effect, Redacted, Schema } from "effect";
import { DestinationError } from "migrate-sdk";

import { ContentstackCli } from "../cli/provisioning/contentstack-cli";
import { requireSupportedContentstackCliVersion } from "../cli/provisioning/require-cli-version";
import { localizedBlockMetadata } from "./localized-blocks";
import { richTextContentstack } from "./rich-text";

/** A Management API record; each caller decodes the fields it uses. */
const UnknownObject = Schema.Record(Schema.String, Schema.Unknown);
type Native = typeof UnknownObject.Type;
const decodeEntries = Schema.decodeUnknownSync(Schema.Array(UnknownObject));
const isErrorResult = Schema.is(
  Schema.Struct({ error_message: Schema.String })
);
const locale = (value: string) => value.toLowerCase();
const object = Schema.decodeUnknownSync(UnknownObject);
const isObject = Schema.is(UnknownObject);
const uid = (input: unknown) =>
  Schema.decodeUnknownSync(Schema.Struct({ uid: Schema.NonEmptyString }))(input)
    .uid;
export const contentstackContentModel = () =>
  installedContentModel(
    existsSync(
      new URL("../recipe/recipes/product-collection.json", import.meta.url)
    )
  );
export function contentstackBlocks(
  entry: ContentPage,
  profile: ContentProfile,
  dependencies: ContentDependencies
) {
  const { assets } = dependencies;
  const link = (value: ContentLink) => ({
    external_url: linkPath(profile, value, entry.locale),
    label: value.label,
  });
  return entry.blocks.map((block) => {
    const richTextKey = `${entry.key}:${block.key}`;
    switch (block.type) {
      case "hero": {
        return {
          hero_section: {
            cta: (block.links ?? []).map(link),
            description: richTextContentstack(block.body ?? [], richTextKey),
            tagline: block.tagline ?? "",
            title: block.title,
            ...(block.imageKey
              ? {
                  image: assets[block.imageKey],
                  image_alt: imageAlt(profile, block.imageKey, entry.locale),
                }
              : {}),
          },
        };
      }
      case "rich-text": {
        return {
          rich_text: { body: richTextContentstack(block.body, richTextKey) },
        };
      }
      case "product-collection": {
        return {
          dynamic_product_collection: {
            description: richTextContentstack(block.body ?? [], richTextKey),
            heading: block.title,
            limit: block.limit,
          },
        };
      }
      case "latest-articles":
      case "featured-articles": {
        throw new Error(
          "Article collections are unavailable in this Contentstack model."
        );
      }
      default: {
        return block satisfies never;
      }
    }
  });
}
/** Contentstack links a translated block to its default-locale block by UID. */
function localizedBlocks(
  entry: ContentPage,
  profile: ContentProfile,
  blocks: ReturnType<typeof contentstackBlocks>,
  existing?: Native
) {
  const master = profile.entries.find(
    (item) =>
      item.key === entry.key && item.locale === profile.model.defaultLocale
  );
  const remote = existing?.components;
  if (
    entry.locale === profile.model.defaultLocale ||
    master?.type !== "page" ||
    !Array.isArray(remote)
  ) {
    return blocks;
  }
  return blocks.map((block, index) => {
    const masterIndex = master.blocks.findIndex(
      (item) => item.key === entry.blocks[index]?.key
    );
    const remoteBlock: unknown = remote[masterIndex];
    if (!isObject(remoteBlock)) {
      return block;
    }
    return Object.fromEntries(
      Object.entries(block).map(([name, fields]) => {
        const { _metadata } = object(remoteBlock[name]);
        return [
          name,
          _metadata === undefined
            ? fields
            : { ...fields, _metadata: localizedBlockMetadata(_metadata) },
        ];
      })
    );
  });
}
function navigationFields(profile: ContentProfile, language: string) {
  const menu = requiredItem(
    profile.navigation,
    (item) => item.locale === language,
    `${language} navigation`
  );
  const link = (value: ContentLink) => ({
    external_url: linkPath(profile, value, language),
    label: value.label,
  });
  const links = (items: typeof menu.items) =>
    items.map((item) => ({
      ...link(item.link),
      children: (item.children ?? []).map(link),
    }));
  // The request leaves out fields the profile does not set.
  return {
    brand_name: menu.brandName,
    footer_description: menu.footerDescription,
    footer_links: menu.footerItems && links(menu.footerItems),
    main_navigation: { items: links(menu.items) },
    title: "Main navigation",
  };
}
function announcementFields(profile: ContentProfile, language: string) {
  const { enabled, key, link, message } = requiredItem(
    profile.announcements,
    (item) => item.locale === language,
    `${language} announcement`
  );
  return {
    enabled,
    link_label: link.label,
    link_url: linkPath(profile, link, language),
    message,
    title: key,
  };
}
export const prepareContentstackContent = (options: {
  alias: string;
  branch: string;
  environment: string;
  directory: string;
}) =>
  Effect.gen(function* () {
    const cli = yield* ContentstackCli;
    yield* requireSupportedContentstackCliVersion();
    const stack = yield* cli.resolveStack(options.alias);
    const endpoints = yield* cli.runtimeEndpoints();
    const rawHost = yield* Schema.decodeUnknownEffect(Schema.NonEmptyString)(
      getContentstackEndpoint(endpoints.region, "contentManagement", true)
    );
    const base = `${(rawHost.startsWith("http")
      ? rawHost
      : `https://${rawHost}`
    ).replace(/\/$/u, "")}/v3`;
    const request = async (
      method: string,
      resourcePath: string,
      data?: unknown,
      allowMissing = false
    ): Promise<Native> => {
      const multipart = data instanceof FormData;
      // JSON.stringify leaves an absent body undefined.
      const response = await fetch(base + resourcePath, {
        body: multipart ? data : JSON.stringify(data),
        headers: {
          api_key: stack.apiKey,
          authorization: Redacted.value(stack.managementToken),
          branch: options.branch,
          ...(multipart ? {} : { "content-type": "application/json" }),
        },
        method,
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      });
      if (allowMissing && response.status === 404) {
        return {};
      }
      const result = object(await response.json());
      if (!response.ok) {
        throw new Error(
          `Contentstack HTTP ${response.status}: ${
            isErrorResult(result)
              ? result.error_message
              : "content operation failed"
          }`
        );
      }
      return result;
    };
    const list = async (type: string, query: Native, language: string) => {
      const result = await request(
        "GET",
        `/content_types/${type}/entries?locale=${locale(
          language
        )}&query=${encodeURIComponent(JSON.stringify(query))}&limit=2`
      );
      return decodeEntries(result.entries);
    };
    const find = async (
      type: string,
      key: string,
      language: string,
      resourcePath?: string
    ) => {
      const [found, duplicate] = await list(
        type,
        { source_key: key },
        language
      );
      if (duplicate) {
        throw new Error(`Ambiguous Contentstack source key: ${key}`);
      }
      if (found) {
        return found;
      }
      if (resourcePath !== undefined) {
        const [entryAtPath] = await list(type, { url: resourcePath }, language);
        return entryAtPath;
      }
      if (type === "navigation" || type === "announcement") {
        const [existing] = await list(type, {}, language);
        return existing;
      }
      return undefined;
    };
    const upsert = async (
      type: string,
      key: string,
      language: string,
      body: Native,
      existing?: Native
    ) => {
      const result = existing
        ? await request(
            "PUT",
            `/content_types/${type}/entries/${uid(existing)}?locale=${locale(
              language
            )}`,
            { entry: { ...body, source_key: key } }
          )
        : await request(
            "POST",
            `/content_types/${type}/entries?locale=${locale(language)}`,
            { entry: { ...body, source_key: key } }
          );
      return object(result.entry);
    };
    const getEntry = async (entry: ContentEntry, profile: ContentProfile) => {
      const type = entry.type === "page" ? "landing_page" : "article";
      const baseItem = requiredItem(
        profile.entries,
        (row) =>
          row.key === entry.key && row.locale === profile.model.defaultLocale,
        `default-locale entry ${entry.key}`
      );
      return {
        entry: await find(
          type,
          `${profile.model.key}:${entry.key}`,
          profile.model.defaultLocale,
          baseItem.path
        ),
        type,
      };
    };
    const publish = async (
      type: string,
      id: string,
      language: string,
      published: boolean
    ) =>
      await request(
        "POST",
        `/content_types/${type}/entries/${id}${
          published ? "/publish" : "/unpublish"
        }?locale=${locale(language)}`,
        {
          entry: {
            environments: [options.environment],
            locales: [locale(language)],
          },
          locale: locale(language),
        }
      );
    const destination: ContentDestination = {
      publicationTarget: options.environment,
      target: `contentstack:${stack.apiKey}:${options.branch}`,
      write: (task, profile, _previous, dependencies) =>
        Effect.tryPromise({
          catch: (cause) =>
            new DestinationError({
              message:
                cause instanceof Error
                  ? cause.message
                  : "Contentstack content operation failed.",
            }),
          try: async () => {
            const contentDependencies = dependencies ?? {
              assets: {},
              categories: {},
            };
            const key = `${profile.model.key}:${task.sourceKey}`;
            if (task.phase === "assets") {
              const asset = requiredItem(
                profile.assets,
                (item) => item.key === task.sourceKey,
                `content asset ${task.sourceKey}`
              );
              const title = `${profile.model.key}:${asset.key}`;
              const found = await request(
                "GET",
                `/assets?query=${encodeURIComponent(
                  JSON.stringify({ title })
                )}&limit=2`
              );
              const existing = decodeEntries(found.assets);
              if (existing.length > 1) {
                throw new Error(`Ambiguous Contentstack asset: ${title}`);
              }
              const source = assetPath(options.directory, asset.source);
              const bytes = /^https?:\/\//u.test(source)
                ? await (async () => {
                    const response = await fetch(source, {
                      signal: AbortSignal.timeout(60_000),
                    });
                    if (!response.ok) {
                      throw new Error(`Asset download HTTP ${response.status}`);
                    }
                    return new Uint8Array(await response.arrayBuffer());
                  })()
                : new Uint8Array(readFileSync(source));
              const form = new FormData();
              form.set(
                "asset[upload]",
                new Blob([bytes]),
                path.basename(new URL(source, "file:///").pathname)
              );
              form.set("asset[title]", title);
              const result = await request(
                existing[0] ? "PUT" : "POST",
                `/assets${existing[0] ? `/${uid(existing[0])}` : ""}`,
                form
              );
              const id = uid(result.asset);
              await request("POST", `/assets/${id}/publish`, {
                asset: {
                  environments: [options.environment],
                  locales: profile.model.locales.map(locale),
                },
              });
              return { id, key: task.key };
            }
            if (task.phase === "navigation" || task.phase === "announcements") {
              const type =
                task.phase === "navigation" ? "navigation" : "announcement";
              const existing = await find(
                type,
                key,
                profile.model.defaultLocale
              );
              const body =
                task.phase === "navigation"
                  ? navigationFields(profile, task.locale)
                  : announcementFields(profile, task.locale);
              const result = await upsert(
                type,
                key,
                task.locale,
                body,
                existing
              );
              await publish(type, uid(result), task.locale, true);
              return { id: uid(result), key: task.key };
            }
            const entry = requiredItem(
              profile.entries,
              (item) =>
                item.key === task.sourceKey && item.locale === task.locale,
              `entry ${task.key}`
            );
            const found = await getEntry(entry, profile);
            if (task.phase === "publication") {
              if (!found.entry) {
                throw new Error(`Missing imported entry: ${entry.key}`);
              }
              // A fresh draft has never been published and requires no unpublish call.
              if (entry.published) {
                await publish(found.type, uid(found.entry), entry.locale, true);
              } else {
                const details = await request(
                  "GET",
                  `/content_types/${found.type}/entries/${uid(
                    found.entry
                  )}?locale=${locale(
                    entry.locale
                  )}&include_publish_details=true`
                );
                const current = object(details.entry);
                if (
                  Array.isArray(current.publish_details) &&
                  current.publish_details.length > 0
                ) {
                  await publish(
                    found.type,
                    uid(found.entry),
                    entry.locale,
                    false
                  );
                }
              }
              return { id: uid(found.entry), key: task.key };
            }
            const heading = { title: entry.title, url: entry.path };
            const body =
              entry.type === "article"
                ? {
                    ...heading,
                    body: richTextContentstack(entry.body, entry.key),
                    summary: entry.summary,
                    ...(entry.imageKey
                      ? {
                          image: contentDependencies.assets[entry.imageKey],
                          image_alt: imageAlt(
                            profile,
                            entry.imageKey,
                            entry.locale
                          ),
                        }
                      : {}),
                  }
                : {
                    ...heading,
                    components: localizedBlocks(
                      entry,
                      profile,
                      contentstackBlocks(entry, profile, contentDependencies),
                      found.entry
                    ),
                    display_title: "",
                    hide_display_title: true,
                  };
            const result = await upsert(
              found.type,
              key,
              entry.locale,
              body,
              found.entry
            );
            return { id: uid(result), key: task.key };
          },
        }),
    };
    return destination;
  });
