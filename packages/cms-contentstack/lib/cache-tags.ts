import {
  collectContentTags,
  lookupTag,
} from "@repo/cms-core/cache-dependencies";
import { cacheLife, cacheTag } from "next/cache";
import { z } from "zod";

const uid = z.string().min(1);
const system = z.object({ uid });
const richTextTarget = z.discriminatedUnion("type", [
  z.object({ "entry-uid": uid, type: z.literal("entry") }),
  z.object({ "asset-uid": uid, type: z.literal("asset") }),
]);

export function contentTags(scope: string, data: unknown, path?: string) {
  return collectContentTags(
    "contentstack",
    path === undefined ? [scope] : [scope, lookupTag("contentstack", path)],
    data,
    (node, add) => {
      if (!(node instanceof Object)) {
        return;
      }
      if ("system" in node) {
        const id = system.safeParse(node.system).data?.uid;
        const kind =
          "__typename" in node && node.__typename === "SysAsset"
            ? "asset"
            : "entry";
        add(id ? { id, kind } : { kind: "unresolved", target: kind });
      }
      if ("type" in node && node.type === "reference" && "attrs" in node) {
        const attrs = richTextTarget.safeParse(node.attrs).data;
        if (attrs?.type === "entry") {
          add({ id: attrs["entry-uid"], kind: "entry" });
        } else if (attrs?.type === "asset") {
          add({ id: attrs["asset-uid"], kind: "asset" });
        } else {
          add({ kind: "unresolved" });
        }
      }
    }
  );
}

export function cacheContent(scope: string, data: unknown, path?: string) {
  const tags = contentTags(scope, data, path);
  if (!tags) {
    cacheLife({ expire: 0, revalidate: 0, stale: 0 });
    return;
  }
  cacheLife("cms");
  cacheTag(...tags);
  return tags;
}

// Match the membership and path tags on the corresponding cached reads.
export function queryTags(contentType: string | undefined, path: unknown) {
  const selectors: string[] = [];
  if (contentType === "navigation") {
    selectors.push("menu");
  }
  if (contentType === "announcement") {
    selectors.push("announcement");
  }
  if (contentType === "landing_page" || contentType === "article") {
    selectors.push("contentstack:sitemap");
    const url = z.string().min(1).safeParse(path).data;
    if (url) {
      selectors.push(lookupTag("contentstack", url));
    }
  }
  return selectors;
}
