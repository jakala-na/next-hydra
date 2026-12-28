import { validateRichTextDocument } from "@contentful/rich-text-types";
import type { Document } from "@contentful/rich-text-types";
import { z } from "zod";

import type { Body } from "./content";

export const resourceId = z.string().regex(/^[\w.-]{1,64}$/u);

// Contentful exposes these editor-defined values as opaque JSON scalars.
export const linkHref = z
  .string()
  .regex(/^(?:https?:\/\/|\/(?!\/)|mailto:|tel:|#)/u);
const link = z.object({ href: linkHref, title: z.string() });
const item = link.extend({
  children: z
    .array(link.extend({ description: z.string().optional() }))
    .optional(),
});
export const menu = z.object({ items: z.array(item) });
const richTextDocument = z.custom<Document>(
  (value: Document) => validateRichTextDocument(value).length === 0
);
export function readDocument(body: Body) {
  return body ? richTextDocument.safeParse(body.json).data : undefined;
}
