import { readFileSync, existsSync } from "node:fs";
import { basename } from "node:path";

import { getContentstackEndpoint } from "@contentstack/utils";
import { installedContentModel, richTextContentstack } from "@repo/cms-core";
import type {
  ContentProfile,
  ContentEntry,
  ContentLink,
  CommerceReferences,
} from "@repo/cms-core";
import type {
  ContentDestination,
  ContentTask,
} from "@repo/cms-core/migrations";
import { assetPath, linkPath } from "@repo/cms-core/profile";
import { Effect, Redacted, Schema } from "effect";
import { DestinationError } from "migrate-sdk";

import { ContentstackCli } from "../cli/provisioning/contentstack-cli";
import { contentstackCliLayer } from "../cli/provisioning/contentstack-cli-live";

type Native = Record<string, unknown>;
const object = (input: unknown) =>
  Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown))(input);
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
  entry: Extract<ContentEntry, { type: "page" }>,
  profile: ContentProfile,
  assets: Readonly<Record<string, string>>,
  references: CommerceReferences,
  entries: Readonly<Record<string, { uid: string; type: string }>>
) {
  const link = (value: ContentLink) =>
    "entryKey" in value && entries[value.entryKey]!.type === "landing_page"
      ? {
          label: value.label,
          internal_content: [
            {
              uid: entries[value.entryKey]!.uid,
              _content_type_uid: entries[value.entryKey]!.type,
            },
          ],
        }
      : {
          label: value.label,
          external_url: linkPath(profile, value, entry.locale),
        };
  return entry.blocks.map((block) => {
    switch (block.type) {
      case "hero":
        return {
          hero_section: {
            title: block.title,
            tagline: block.tagline ?? "",
            description: richTextContentstack(block.body ?? []),
            cta: (block.links ?? []).map(link),
            ...(block.imageKey
              ? {
                  image: assets[block.imageKey],
                  image_alt: profile.assets.find(
                    (asset) => asset.key === block.imageKey
                  )!.alt[entry.locale],
                }
              : {}),
          },
        };
      case "rich-text":
        return { rich_text: { body: richTextContentstack(block.body) } };
      case "product-collection":
        return {
          dynamic_product_collection: {
            heading: block.title,
            description: richTextContentstack(block.body ?? []),
            limit: block.limit,
            product_category: {
              data: [{ id: references.categories[block.categoryKey] }],
            },
          },
        };
    }
  });
}
export const prepareContentstackContent = (options: {
  alias: string;
  branch: string;
  environment: string;
  directory: string;
  references: CommerceReferences;
}) =>
  Effect.gen(function* () {
    const cli = yield* ContentstackCli;
    const stack = yield* cli.resolveStack(options.alias);
    const endpoints = yield* cli.runtimeEndpoints();
    const rawHost = String(
      getContentstackEndpoint(endpoints.region, "contentManagement", true)
    );
    const base =
      (rawHost.startsWith("http") ? rawHost : "https://" + rawHost).replace(
        /\/$/u,
        ""
      ) + "/v3";
    const request = async (
      method: string,
      path: string,
      data?: unknown,
      allowMissing = false
    ): Promise<Native> => {
      const multipart = data instanceof FormData;
      const response = await fetch(base + path, {
        method,
        headers: {
          api_key: stack.apiKey,
          authorization: Redacted.value(stack.managementToken),
          branch: options.branch,
          ...(multipart ? {} : { "content-type": "application/json" }),
        },
        body:
          data === undefined
            ? undefined
            : multipart
              ? data
              : JSON.stringify(data),
        signal: AbortSignal.timeout(60_000),
        redirect: "error",
      });
      if (allowMissing && response.status === 404) return {};
      const result = object(await response.json());
      if (!response.ok)
        throw new Error(
          "Contentstack HTTP " +
            response.status +
            ": " +
            String(result.error_message ?? "content operation failed")
        );
      return result;
    };
    const locale = (value: string) => value.toLowerCase();
    const list = async (type: string, query: Native, language: string) => {
      const result = await request(
        "GET",
        "/content_types/" +
          type +
          "/entries?locale=" +
          locale(language) +
          "&query=" +
          encodeURIComponent(JSON.stringify(query)) +
          "&limit=2"
      );
      return Schema.decodeUnknownSync(
        Schema.Array(Schema.Record(Schema.String, Schema.Unknown))
      )(result.entries);
    };
    const find = async (
      type: string,
      key: string,
      language: string,
      path?: string
    ) => {
      const found = await list(type, { source_key: key }, language);
      if (found.length > 1)
        throw new Error("Ambiguous Contentstack source key: " + key);
      if (found[0]) return found[0];
      if (path !== undefined)
        return (await list(type, { url: path }, language))[0];
      if (type === "navigation" || type === "announcement")
        return (await list(type, {}, language))[0];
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
            "/content_types/" +
              type +
              "/entries/" +
              uid(existing) +
              "?locale=" +
              locale(language),
            { entry: { ...body, source_key: key } }
          )
        : await request(
            "POST",
            "/content_types/" + type + "/entries?locale=" + locale(language),
            { entry: { ...body, source_key: key } }
          );
      return object(result.entry);
    };
    const getEntry = async (entry: ContentEntry, profile: ContentProfile) => {
      const type = entry.type === "page" ? "landing_page" : "article";
      const base = profile.entries.find(
        (row) =>
          row.key === entry.key && row.locale === profile.model.defaultLocale
      )!;
      return {
        type,
        entry: await find(
          type,
          profile.model.key + ":" + entry.key,
          profile.model.defaultLocale,
          base.path
        ),
      };
    };
    const publish = async (
      type: string,
      id: string,
      language: string,
      published: boolean
    ) =>
      request(
        "POST",
        "/content_types/" +
          type +
          "/entries/" +
          id +
          (published ? "/publish" : "/unpublish") +
          "?locale=" +
          locale(language),
        {
          entry: {
            environments: [options.environment],
            locales: [locale(language)],
          },
          locale: locale(language),
        }
      );
    const destination: ContentDestination = {
      target: "contentstack:" + stack.apiKey + ":" + options.branch,
      write: (task, profile) =>
        Effect.tryPromise({
          try: async () => {
            const key = profile.model.key + ":" + task.sourceKey;
            if (task.phase === "model") {
              for (const type of [
                "landing_page",
                "navigation",
                "announcement",
                "article",
              ]) {
                const native = JSON.parse(
                  readFileSync(
                    new URL(
                      "../recipe/content_types/" + type + ".json",
                      import.meta.url
                    ),
                    "utf8"
                  )
                );
                if (
                  type === "landing_page" &&
                  existsSync(
                    new URL(
                      "../recipe/recipes/product-collection.json",
                      import.meta.url
                    )
                  )
                ) {
                  const recipe = JSON.parse(
                    readFileSync(
                      new URL(
                        "../recipe/recipes/product-collection.json",
                        import.meta.url
                      ),
                      "utf8"
                    )
                  );
                  native.schema
                    .find((field: Native) => field.uid === "components")
                    .blocks.push(recipe.contentType.block);
                }
                const current = await request(
                  "GET",
                  "/content_types/" + type,
                  undefined,
                  true
                );
                if (current.content_type) {
                  const existing = object(current.content_type);
                  const fields: Native[] = Schema.decodeUnknownSync(
                    Schema.Array(Schema.Record(Schema.String, Schema.Unknown))
                  )(existing.schema).map((field) => ({ ...field }));
                  for (const field of native.schema) {
                    const old = fields.find(
                      (candidate) => candidate.uid === field.uid
                    );
                    if (!old) fields.push(field);
                    else if (field.uid === "components") {
                      const blocks = [
                        ...Schema.decodeUnknownSync(
                          Schema.Array(
                            Schema.Record(Schema.String, Schema.Unknown)
                          )
                        )(old.blocks),
                      ];
                      for (const block of field.blocks) {
                        const index = blocks.findIndex(
                          (candidate) => candidate.uid === block.uid
                        );
                        if (index < 0) blocks.push(block);
                        else {
                          const oldBlock = blocks[index]!;
                          const oldFields = [
                            ...Schema.decodeUnknownSync(
                              Schema.Array(
                                Schema.Record(Schema.String, Schema.Unknown)
                              )
                            )(oldBlock.schema),
                          ];
                          for (const field of block.schema)
                            if (
                              !oldFields.some(
                                (candidate) => candidate.uid === field.uid
                              )
                            )
                              oldFields.push(field);
                          blocks[index] = { ...oldBlock, schema: oldFields };
                        }
                      }
                      old.blocks = blocks;
                    }
                  }
                  await request("PUT", "/content_types/" + type, {
                    content_type: { ...existing, schema: fields },
                  });
                } else
                  await request("POST", "/content_types", {
                    content_type: native,
                  });
              }
              const languages = await request("GET", "/locales");
              const codes = new Set(
                Schema.decodeUnknownSync(
                  Schema.Array(Schema.Struct({ code: Schema.String }))
                )(languages.locales).map((item) => item.code)
              );
              for (const code of profile.model.locales.map(locale))
                if (!codes.has(code))
                  await request("POST", "/locales", {
                    locale: {
                      code,
                      name: code,
                      fallback_locale: locale(profile.model.defaultLocale),
                    },
                  });
              return { key: task.key, id: stack.apiKey };
            }
            if (task.phase === "assets") {
              const asset = profile.assets.find(
                (item) => item.key === task.sourceKey
              )!;
              const title = profile.model.key + ":" + asset.key;
              const found = await request(
                "GET",
                "/assets?query=" +
                  encodeURIComponent(JSON.stringify({ title })) +
                  "&limit=2"
              );
              const existing = Schema.decodeUnknownSync(
                Schema.Array(Schema.Record(Schema.String, Schema.Unknown))
              )(found.assets);
              if (existing.length > 1)
                throw new Error("Ambiguous Contentstack asset: " + title);
              const source = assetPath(options.directory, asset.source);
              const bytes = /^https?:\/\//u.test(source)
                ? await (async () => {
                    const response = await fetch(source, {
                      signal: AbortSignal.timeout(60_000),
                    });
                    if (!response.ok)
                      throw new Error("Asset download HTTP " + response.status);
                    return new Uint8Array(await response.arrayBuffer());
                  })()
                : new Uint8Array(readFileSync(source));
              const form = new FormData();
              form.set(
                "asset[upload]",
                new Blob([bytes]),
                basename(new URL(source, "file:///").pathname)
              );
              form.set("asset[title]", title);
              const result = await request(
                existing[0] ? "PUT" : "POST",
                "/assets" + (existing[0] ? "/" + uid(existing[0]) : ""),
                form
              );
              const id = uid(result.asset);
              await request("POST", "/assets/" + id + "/publish", {
                asset: {
                  environments: [options.environment],
                  locales: profile.model.locales.map(locale),
                },
              });
              return { key: task.key, id };
            }
            if (task.phase === "navigation" || task.phase === "announcements") {
              const type =
                task.phase === "navigation" ? "navigation" : "announcement";
              const existing = await find(
                type,
                key,
                profile.model.defaultLocale
              );
              const body: Native = {
                title:
                  task.phase === "navigation"
                    ? "Main navigation"
                    : task.sourceKey,
              };
              if (task.phase === "navigation") {
                const menu = profile.navigation.find(
                  (item) => item.locale === task.locale
                )!;
                const link = (value: ContentLink) => ({
                  label: value.label,
                  external_url: linkPath(profile, value, task.locale!),
                });
                body.main_navigation = {
                  items: menu.items.map((item) => ({
                    ...link(item.link),
                    children: (item.children ?? []).map(link),
                  })),
                };
              } else {
                const item = profile.announcements.find(
                  (item) => item.locale === task.locale
                )!;
                Object.assign(body, {
                  enabled: item.enabled,
                  message: item.message,
                  link_label: item.link.label,
                  link_url: linkPath(profile, item.link, item.locale),
                });
              }
              const result = await upsert(
                type,
                key,
                task.locale!,
                body,
                existing
              );
              await publish(type, uid(result), task.locale!, true);
              return { key: task.key, id: uid(result) };
            }
            const entry = profile.entries.find(
              (item) =>
                item.key === task.sourceKey && item.locale === task.locale
            )!;
            const found = await getEntry(entry, profile);
            if (task.phase === "publication") {
              if (!found.entry)
                throw new Error("Missing imported entry: " + entry.key);
              // A fresh draft has never been published and requires no unpublish call.
              if (entry.published)
                await publish(found.type, uid(found.entry), entry.locale, true);
              else {
                const current = object(
                  (
                    await request(
                      "GET",
                      "/content_types/" +
                        found.type +
                        "/entries/" +
                        uid(found.entry) +
                        "?locale=" +
                        locale(entry.locale) +
                        "&include_publish_details=true"
                    )
                  ).entry
                );
                if (
                  Array.isArray(current.publish_details) &&
                  current.publish_details.length
                )
                  await publish(
                    found.type,
                    uid(found.entry),
                    entry.locale,
                    false
                  );
              }
              return { key: task.key, id: uid(found.entry) };
            }
            let body: Native = { title: entry.title, url: entry.path };
            if (entry.type === "article")
              body = {
                ...body,
                summary: entry.summary,
                body: richTextContentstack(entry.body),
              };
            else
              body = {
                ...body,
                display_title: "",
                hide_display_title: true,
                components: [],
              };
            if (task.phase === "content") {
              const assets: Record<string, string> = {};
              for (const asset of profile.assets) {
                const found = await request(
                  "GET",
                  "/assets?query=" +
                    encodeURIComponent(
                      JSON.stringify({
                        title: profile.model.key + ":" + asset.key,
                      })
                    ) +
                    "&limit=2"
                );
                const rows = Schema.decodeUnknownSync(
                  Schema.Array(Schema.Record(Schema.String, Schema.Unknown))
                )(found.assets);
                if (rows.length !== 1)
                  throw new Error("Missing or ambiguous asset: " + asset.key);
                assets[asset.key] = uid(rows[0]);
              }
              if (entry.type === "page") {
                const entries: Record<string, { uid: string; type: string }> =
                  {};
                for (const other of profile.entries.filter(
                  (item) => item.locale === profile.model.defaultLocale
                )) {
                  const found = await getEntry(other, profile);
                  if (!found.entry)
                    throw new Error("Missing imported entry: " + other.key);
                  entries[other.key] = {
                    uid: uid(found.entry),
                    type: found.type,
                  };
                }
                body.components = contentstackBlocks(
                  entry,
                  profile,
                  assets,
                  options.references,
                  entries
                );
              } else if (entry.imageKey) {
                body.image = assets[entry.imageKey];
                body.image_alt = profile.assets.find(
                  (asset) => asset.key === entry.imageKey
                )!.alt[entry.locale];
              }
            }
            // Base entries already exist after the shell phase; PUT also creates localizations.
            if (
              task.phase === "entries" &&
              found.entry &&
              entry.locale === profile.model.defaultLocale
            )
              return { key: task.key, id: uid(found.entry) };
            const result = await upsert(
              found.type,
              key,
              entry.locale,
              body,
              found.entry
            );
            return { key: task.key, id: uid(result) };
          },
          catch: (cause) =>
            new DestinationError({
              message:
                cause instanceof Error
                  ? cause.message
                  : "Contentstack content operation failed.",
            }),
        }),
    };
    return destination;
  }).pipe(Effect.provide(contentstackCliLayer));
