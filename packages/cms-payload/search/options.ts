import type { Payload, Where } from "payload";
import { z } from "zod";

// Only collections with a public Resource projection can be enabled.
export const searchOptions = z
  .object({
    collections: z.array(z.literal("pages")),
    pageKinds: z
      .array(z.enum(["article", "landing"]))
      .nonempty()
      .optional(),
  })
  .strict();
export type SearchOptions = z.infer<typeof searchOptions>;
export const pluginSlug = "content-search";

export function pageIndexing(cms: Payload) {
  const plugin = cms.config.plugins?.find(({ slug }) => slug === pluginSlug);
  const options = searchOptions.parse(plugin?.options);
  const where: Where = options.pageKinds
    ? { kind: { in: options.pageKinds } }
    : {};
  return {
    enabled: options.collections.includes("pages"),
    where,
  };
}
