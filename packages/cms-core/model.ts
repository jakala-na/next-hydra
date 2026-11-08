import { Schema } from "effect";

export const ContentKey = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9-]*$/u)
);
const text = Schema.NonEmptyString;
const path = Schema.String.check(Schema.isPattern(/^\/(?!\/)[^?#]*$/u));
export const ContentLink = Schema.Union([
  Schema.Struct({ label: text, entryKey: ContentKey }),
  Schema.Struct({
    label: text,
    url: Schema.String.check(
      Schema.isPattern(/^(?:https?:\/\/|\/(?!\/)|mailto:|tel:|#)/u)
    ),
  }),
]);
export type ContentLink = typeof ContentLink.Type;
export const RichText = Schema.Array(
  Schema.Struct({
    type: Schema.Literals(["paragraph", "heading"]),
    level: Schema.optionalKey(Schema.Literals([2, 3, 4])),
    children: Schema.NonEmptyArray(
      Schema.Struct({
        text: Schema.String,
        marks: Schema.optionalKey(
          Schema.Array(Schema.Literals(["bold", "italic"]))
        ),
      })
    ),
  })
);
export type RichText = typeof RichText.Type;
export const ContentAsset = Schema.Struct({
  key: ContentKey,
  source: text,
  alt: Schema.Record(Schema.String, Schema.String),
});
export type ContentAsset = typeof ContentAsset.Type;
export const ContentBlock = Schema.Union([
  Schema.Struct({
    key: ContentKey,
    type: Schema.Literal("hero"),
    title: text,
    tagline: Schema.optionalKey(Schema.String),
    body: Schema.optionalKey(RichText),
    imageKey: Schema.optionalKey(ContentKey),
    links: Schema.optionalKey(
      Schema.Array(ContentLink).check(Schema.isMaxLength(2))
    ),
  }),
  Schema.Struct({
    key: ContentKey,
    type: Schema.Literal("rich-text"),
    body: RichText,
  }),
  Schema.Struct({
    key: ContentKey,
    type: Schema.Literal("product-collection"),
    title: text,
    body: Schema.optionalKey(RichText),
    categoryKey: ContentKey,
    limit: Schema.Literals([3, 6, 9]),
  }),
]);
export type ContentBlock = typeof ContentBlock.Type;
const entryFields = {
  key: ContentKey,
  locale: text,
  title: text,
  path,
  published: Schema.Boolean,
};
export const ContentEntry = Schema.Union([
  Schema.Struct({
    ...entryFields,
    type: Schema.Literal("page"),
    blocks: Schema.Array(ContentBlock),
  }),
  Schema.Struct({
    ...entryFields,
    type: Schema.Literal("article"),
    summary: text,
    body: RichText,
    imageKey: Schema.optionalKey(ContentKey),
  }),
]);
export type ContentEntry = typeof ContentEntry.Type;

const navigationItem = Schema.Struct({
  link: ContentLink,
  children: Schema.optionalKey(Schema.Array(ContentLink)),
});
export const ContentNavigation = Schema.Struct({
  key: Schema.Literal("main"),
  locale: text,
  items: Schema.Array(navigationItem),
});
export type ContentNavigation = typeof ContentNavigation.Type;
export const ContentAnnouncement = Schema.Struct({
  key: ContentKey,
  locale: text,
  message: text,
  link: ContentLink,
  enabled: Schema.Boolean,
});
export type ContentAnnouncement = typeof ContentAnnouncement.Type;
export const ContentModel = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  key: ContentKey,
  defaultLocale: text,
  locales: Schema.NonEmptyArray(text),
  entryTypes: Schema.NonEmptyArray(Schema.Literals(["page", "article"])),
  blockTypes: Schema.Array(
    Schema.Literals(["hero", "rich-text", "product-collection"])
  ),
});
export type ContentModel = typeof ContentModel.Type;
export const ContentProfile = Schema.Struct({
  model: ContentModel,
  assets: Schema.Array(ContentAsset),
  entries: Schema.Array(ContentEntry),
  navigation: Schema.Array(ContentNavigation),
  announcements: Schema.Array(ContentAnnouncement),
});
export type ContentProfile = typeof ContentProfile.Type;
export const ContentResource = Schema.Struct({ key: text, id: text });
export type ContentResource = typeof ContentResource.Type;
export const ContentPage = ContentEntry.members[0];
export type ContentPage = typeof ContentPage.Type;
export const ContentArticle = ContentEntry.members[1];
export type ContentArticle = typeof ContentArticle.Type;
export interface ContentDependencies {
  readonly assets: Readonly<Record<string, string>>;
  readonly categories: Readonly<Record<string, string>>;
}

export const installedContentModel = (commerce: boolean): ContentModel => ({
  schemaVersion: 1,
  key: "site",
  defaultLocale: "en-US",
  locales: ["en-US"],
  entryTypes: ["page", "article"],
  blockTypes: commerce
    ? ["hero", "rich-text", "product-collection"]
    : ["hero", "rich-text"],
});
export const contentSchemas = {
  model: ContentModel,
  assets: Schema.Array(ContentAsset),
  entries: Schema.Array(ContentEntry),
  navigation: Schema.Array(ContentNavigation),
  announcements: Schema.Array(ContentAnnouncement),
};
export function jsonSchema(schema: Schema.Top) {
  const doc = Schema.toJsonSchemaDocument(
    Schema.toEncoded(Schema.toCodecJson(schema)),
    { onExcessProperty: "error" }
  );
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $defs: doc.definitions,
    ...doc.schema,
  };
}
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
export function richTextHtml(body: RichText): string {
  return body
    .map((block) => {
      const tag = block.type === "heading" ? "h" + (block.level ?? 2) : "p";
      const content = block.children
        .map((span) => {
          let value = escapeHtml(span.text);
          for (const mark of span.marks ?? [])
            value =
              mark === "bold"
                ? "<strong>" + value + "</strong>"
                : "<em>" + value + "</em>";
          return value;
        })
        .join("");
      return "<" + tag + ">" + content + "</" + tag + ">";
    })
    .join("");
}
export function richTextContentstack(body: RichText) {
  return {
    type: "doc",
    children: body.map((block) => ({
      type: block.type === "heading" ? "h" + (block.level ?? 2) : "p",
      children: block.children.map((span) => ({
        type: "text",
        text: span.text,
        ...(span.marks?.includes("bold") ? { bold: true } : {}),
        ...(span.marks?.includes("italic") ? { italic: true } : {}),
      })),
    })),
  };
}

/** Specialize generation to the selected model; decoding also checks relationships. */
export function profileSchema(model: ContentModel) {
  const blockNames = ["hero", "rich-text", "product-collection"] as const;
  const blocks = ContentBlock.members.filter((_schema, index) =>
    model.blockTypes.includes(blockNames[index]!)
  );
  const entries = [
    Schema.Struct({
      ...ContentEntry.members[0].fields,
      locale: Schema.Literals(model.locales),
      blocks: Schema.Array(Schema.Union(blocks)),
    }),
    Schema.Struct({
      ...ContentEntry.members[1].fields,
      locale: Schema.Literals(model.locales),
    }),
  ].filter((_schema, index) =>
    model.entryTypes.includes(index === 0 ? "page" : "article")
  );
  return Schema.Struct({
    ...ContentProfile.fields,
    entries: Schema.Array(Schema.Union(entries)),
  });
}
