import type { IFieldOptions } from "contentful-migration";

import type { SchemaMigration } from "../types";

const makeField = (
  id: string,
  type: IFieldOptions["type"] = "Symbol",
  required = false
) => ({
  id,
  localized: true,
  name: id,
  required,
  type,
});
const title = makeField("title", "Symbol", true);
const path = makeField("path", "Symbol", true);
const pages = [{ linkContentType: ["article", "landingPage"] }];
function references(
  id: string,
  targets: string[],
  max?: number,
  required = false
) {
  return {
    ...makeField(id, "Array", required),
    items: {
      linkType: "Entry" as const,
      type: "Link" as const,
      validations: [{ linkContentType: targets }],
    },
    validations:
      max === undefined
        ? []
        : [{ size: { max, ...(required ? { min: 1 } : {}) } }],
  };
}

function entryLink(id: string, targets: string[]) {
  return {
    ...makeField(id, "Link"),
    linkType: "Entry" as const,
    validations: [{ linkContentType: targets }],
  };
}

function sameTargets(expected: string[], actual?: string[]) {
  return (
    actual?.length === expected.length &&
    expected.every((id) => actual.includes(id))
  );
}

export const up: SchemaMigration = (migration, schema, model) => {
  const commerce = model.blockTypes.includes("product-collection");
  const blocks = [
    "hero",
    "richTextBlock",
    "featuredArticles",
    ...(commerce ? ["dynamicProductCollection"] : []),
  ];
  const nodes = {
    "embedded-entry-block": [{ linkContentType: blocks }],
    "embedded-entry-inline": pages,
    "entry-hyperlink": pages,
  };
  const body = {
    ...makeField("body", "RichText"),
    validations: [
      { enabledMarks: ["bold", "italic"] },
      {
        enabledNodeTypes: [
          "heading-2",
          "heading-3",
          "heading-4",
          "asset-hyperlink",
          "embedded-asset-block",
          ...Object.keys(nodes),
          "hyperlink",
        ],
      },
      { nodes },
    ],
  };
  const image = { ...makeField("image", "Link"), linkType: "Asset" as const };
  const types: {
    id: string;
    name: string;
    fields: (IFieldOptions & { id: string })[];
  }[] = [
    {
      fields: [
        makeField("label", "Symbol", true),
        entryLink("internalContent", ["article", "landingPage"]),
        makeField("externalUrl"),
      ],
      id: "callToAction",
      name: "Call to action",
    },
    {
      fields: [title, body, references("articles", ["article"], 3, true)],
      id: "featuredArticles",
      name: "Featured articles",
    },
    ...(commerce
      ? [
          {
            fields: [
              title,
              body,
              makeField("productCategory"),
              {
                ...makeField("limit", "Integer", true),
                validations: [{ in: [3, 6, 9] }],
              },
            ],
            id: "dynamicProductCollection",
            name: "Dynamic product collection",
          },
        ]
      : []),
    {
      fields: [
        title,
        makeField("tagline"),
        body,
        image,
        references("actions", ["callToAction"], 2),
      ],
      id: "hero",
      name: "Hero",
    },
    { fields: [title, body], id: "richTextBlock", name: "Rich text block" },
    {
      fields: [title, path, makeField("summary", "Text"), body, image],
      id: "article",
      name: "Article",
    },
    {
      fields: [title, path, references("components", blocks)],
      id: "landingPage",
      name: "Landing page",
    },
    {
      fields: [
        title,
        makeField("menu", "Object"),
        makeField("footer", "Object"),
        makeField("brandName"),
        makeField("footerDescription", "Text"),
      ],
      id: "navigation",
      name: "Navigation",
    },
    {
      fields: [
        title,
        makeField("enabled", "Boolean"),
        makeField("message", "Text"),
        entryLink("action", ["callToAction"]),
      ],
      id: "announcement",
      name: "Announcement",
    },
  ];

  for (const id of schema.keys()) {
    if (!types.some((type) => type.id === id)) {
      throw new Error(`Incompatible Contentful type ${id}.`);
    }
  }
  for (const { id, name, fields } of types) {
    const existing = schema.get(id);
    if (existing) {
      for (const field of fields) {
        const actual = existing.fields.find((item) => item.id === field.id);
        if (
          !actual ||
          actual.type !== field.type ||
          actual.required !== field.required ||
          !actual.localized ||
          actual.disabled ||
          actual.omitted ||
          actual.linkType !== field.linkType ||
          (field.linkType === "Entry" &&
            !sameTargets(
              field.validations?.flatMap((v) => v.linkContentType ?? []) ?? [],
              actual.validations?.flatMap((v) => v.linkContentType ?? [])
            )) ||
          (field.items &&
            (actual.items?.type !== "Link" ||
              actual.items.linkType !== "Entry" ||
              !sameTargets(
                field.items.validations?.flatMap(
                  (v) => v.linkContentType ?? []
                ) ?? [],
                actual.items.validations?.flatMap(
                  (v) => v.linkContentType ?? []
                )
              )))
        ) {
          throw new Error(
            `Incompatible Contentful type ${id}. Check field ${field.id}.`
          );
        }
      }
      continue;
    }
    const type = migration.createContentType(id, {
      displayField: id === "callToAction" ? "label" : "title",
      name,
    });
    for (const { id: fieldId, ...options } of fields) {
      type.createField(fieldId, options);
    }
  }
};
