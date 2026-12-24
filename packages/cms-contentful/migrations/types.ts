import type { ContentModel } from "@repo/cms-core";
import type Migration from "contentful-migration";
import { z } from "zod";

const validations = z
  .array(
    z
      .object({
        enabledNodeTypes: z.array(z.string()).optional(),
        linkContentType: z.array(z.string()).optional(),
      })
      .passthrough()
  )
  .optional();

const field = z
  .object({
    deleted: z.boolean().optional(),
    disabled: z.boolean().optional(),
    id: z.string(),
    items: z
      .object({
        linkType: z.string().optional(),
        type: z.string(),
        validations,
      })
      .passthrough()
      .optional(),
    linkType: z.string().optional(),
    localized: z.boolean().default(false),
    omitted: z.boolean().optional(),
    required: z.boolean().default(false),
    type: z.string(),
    validations,
  })
  .passthrough();

export const definition = z
  .object({
    displayField: z.string().optional(),
    fields: z.array(field),
    name: z.string().optional(),
  })
  .passthrough();

export const contentType = definition.extend({
  sys: z.object({
    id: z.string(),
    publishedVersion: z.number().optional(),
    version: z.number(),
  }),
});

export type ContentType = z.infer<typeof contentType>;
export type SchemaMigration = (
  migration: Migration,
  schema: ReadonlyMap<string, ContentType>,
  model: ContentModel
) => void | Promise<void>;
