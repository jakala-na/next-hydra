import {
  collectContentTags,
  lookupTag,
} from "@repo/cms-core/cache-dependencies";
import { isRevalidatableTag } from "@repo/next-config/cache-tag";
import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";

const reference = z.object({ id: z.string(), linkType: z.string().optional() });

// GraphQL selections and rich text link targets both carry sys.id. Include
// unresolved targets so publishing an embedded entry refreshes its parent.
export function contentTags(scope: string, data: unknown, path?: string) {
  if (data === null || data === undefined) {
    return;
  }
  const tags = collectContentTags(
    "contentful",
    path === undefined ? [scope] : [scope, lookupTag("contentful", path)],
    data,
    (node, add) => {
      if (node instanceof Object && "sys" in node) {
        const sys = reference.safeParse(node.sys).data;
        if (sys) {
          const asset =
            ("__typename" in node && node.__typename === "Asset") ||
            sys.linkType === "Asset";
          add({ id: sys.id, kind: asset ? "asset" : "entry" });
        }
      }
    }
  );
  return tags?.every(isRevalidatableTag) ? tags : undefined;
}

export function cacheContent(scope: string, data: unknown, path?: string) {
  const tags = contentTags(scope, data, path);
  if (!tags) {
    // A cached miss or an incomplete set of dependencies can outlive a publish.
    cacheLife({ expire: 0, revalidate: 0, stale: 0 });
    return;
  }
  cacheLife("cms");
  cacheTag(...tags);
  return tags;
}

// Match the membership and path tags on the corresponding cached reads.
export function queryTags(type: string | undefined, localizedPath: unknown) {
  // Removal events can omit contentType. The sitemap has no individual entry tags.
  if (!type) {
    return ["contentful:sitemap"];
  }
  const selectors: string[] = [];
  if (type === "navigation") {
    selectors.push("menu");
  }
  if (type === "announcement") {
    selectors.push("announcement");
  }
  if (type === "landingPage" || type === "article") {
    selectors.push("contentful:sitemap");
    const paths = z
      .record(z.string(), z.string())
      .safeParse(localizedPath).data;
    if (paths) {
      for (const path of Object.values(paths)) {
        selectors.push(lookupTag("contentful", path));
      }
    }
  }
  return selectors;
}
