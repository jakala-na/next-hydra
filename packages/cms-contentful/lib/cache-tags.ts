import { isRevalidatableTag } from "@repo/next-config/cache-tag";
import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";

const MAX_TAGS = 128;
const reference = z.object({ id: z.string(), linkType: z.string().optional() });

// GraphQL selections and rich text link targets both carry sys.id. Include
// unresolved targets so publishing an embedded entry refreshes its parent.
export function contentTags(scope: string, data: unknown) {
  if (data === null || data === undefined) {
    return;
  }
  const tags = new Set(["contentful", scope]);
  function visit(value: unknown): void {
    if (!(value instanceof Object) || tags.size > MAX_TAGS) {
      return;
    }
    if ("sys" in value) {
      const sys = reference.safeParse(value.sys).data;
      if (sys) {
        const asset =
          ("__typename" in value && value.__typename === "Asset") ||
          sys.linkType === "Asset";
        tags.add(`contentful:${asset ? "asset" : "entry"}:${sys.id}`);
      }
    }
    for (const child of Object.values(value)) {
      visit(child);
    }
  }
  visit(data);
  const result = [...tags];
  return tags.size <= MAX_TAGS && result.every(isRevalidatableTag)
    ? result
    : undefined;
}

export function cacheContent(scope: string, data: unknown) {
  const tags = contentTags(scope, data);
  if (!tags) {
    // A cached miss or an incomplete set of dependencies can outlive a publish.
    cacheLife({ expire: 0, revalidate: 0, stale: 0 });
    return;
  }
  if (scope === "menu") {
    cacheLife("days");
  } else {
    cacheLife("hours");
  }
  cacheTag(...tags);
  return tags;
}
