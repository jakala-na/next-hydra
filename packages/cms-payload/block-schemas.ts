import type { Block } from "payload";
import { z } from "zod";

export const hero: Block = {
  fields: [
    { name: "title", required: true, type: "text" },
    { name: "tagline", type: "text" },
    { name: "description", type: "textarea" },
    { name: "image", relationTo: "media", type: "upload" },
    {
      fields: [
        { name: "label", type: "text", required: true },
        { name: "url", type: "text", required: true },
      ],
      name: "links",
      type: "array",
    },
  ],
  slug: "hero",
};
export const richText: Block = {
  fields: [{ name: "content", required: true, type: "richText" }],
  slug: "richText",
};
export const featuredArticles: Block = {
  fields: [
    { name: "title", required: true, type: "text" },
    { name: "description", type: "textarea" },
    {
      filterOptions: { kind: { equals: "article" } },
      hasMany: true,
      name: "articles",
      relationTo: "pages",
      required: true,
      type: "relationship",
    },
  ],
  slug: "featuredArticles",
};
export const latestArticles: Block = {
  fields: [
    { name: "title", required: true, type: "text" },
    { name: "description", type: "textarea" },
    {
      defaultValue: 6,
      max: 24,
      min: 1,
      name: "limit",
      required: true,
      type: "number",
      validate: (value: number | null | undefined) =>
        z.number().int().min(1).max(24).safeParse(value).success
          ? true
          : "Choose a whole number from 1 to 24",
    },
  ],
  slug: "latestArticles",
};
