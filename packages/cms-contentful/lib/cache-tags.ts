import { collectContentTags } from "@repo/cms-core/cache-dependencies";
import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";

const reference = z.object({ id: z.string(), linkType: z.string().optional() });

// GraphQL selections and rich text link targets both carry sys.id. Include
// unresolved targets so publishing an embedded entry refreshes its parent.
export function contentTags(scope: string, data: unknown) {
  if (data === null || data === undefined) {
    return;
  }
  return collectContentTags(scope, data, (node, add) => {
    if (node instanceof Object && "sys" in node) {
      const sys = reference.safeParse(node.sys).data;
      if (sys) {
        const asset =
          ("__typename" in node && node.__typename === "Asset") ||
          sys.linkType === "Asset";
        add({ id: sys.id, kind: asset ? "asset" : "entry" });
      }
    }
  });
}

export function cacheContent(scope: string, data: unknown) {
  const tags = contentTags(scope, data);
  if (!tags) {
    // A cached miss or an incomplete set of dependencies can outlive a publish.
    cacheLife({ expire: 0, revalidate: 0, stale: 0 });
    return;
  }
  cacheLife("cms");
  cacheTag(...tags);
  return tags;
}
