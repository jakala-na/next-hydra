import { createHash } from "node:crypto";

import {
  collectContentTags,
  referenceChangeTags,
} from "@repo/cms-core/cache-dependencies";
import type { ContentKind } from "@repo/cms-core/cache-dependencies";
import { z } from "zod";

import { contentTag, pagePath } from "./paths";

export const settingsTag = "payload:settings";
export const sitemapTag = "payload:sitemap";
export const latestTag = "payload:latest";
export const routeTag = (path: string) =>
  `payload:route:${createHash("sha256").update(path).digest("hex")}`;
const identity = z.number().int().positive();
const document = z.object({
  id: identity,
  kind: z.enum(["article", "landing"]).optional(),
  slug: z.string().optional(),
});

// Payload leaves IDs in place at the depth limit and for unreadable relationships.
// Both those IDs and expanded documents must invalidate the parent on publish.
export function contentTags(
  scope: string,
  data: unknown,
  selected?: readonly number[]
) {
  return collectContentTags(
    scope,
    { data, articles: selected },
    (node, add) => {
      function reference(kind: ContentKind, value: unknown) {
        const id =
          identity.safeParse(value).data ?? document.safeParse(value).data?.id;
        add(
          id === undefined
            ? { kind: "unresolved", target: kind }
            : { kind, id: String(id) }
        );
      }
      if (!(node instanceof Object)) {
        return;
      }
      if (
        "kind" in node &&
        (node.kind === "article" || node.kind === "landing")
      ) {
        reference("entry", node);
      }
      if ("image" in node && node.image !== null && node.image !== undefined) {
        reference("asset", node.image);
      }
      if ("articles" in node && Array.isArray(node.articles)) {
        for (const article of node.articles) {
          reference("entry", article);
        }
      }
      if (
        "relationTo" in node &&
        (node.relationTo === "media" || node.relationTo === "pages")
      ) {
        reference(
          node.relationTo === "media" ? "asset" : "entry",
          "value" in node ? node.value : undefined
        );
      }
    }
  );
}

// Persist one change descriptor and the affected paths in the existing transactional queue.
export function cacheChange(
  collection: string,
  current: unknown,
  previous?: unknown
) {
  const paths = new Set<string>();
  const doc = document.safeParse(current).data;
  const prior = document.safeParse(previous).data;
  if (collection === "site-settings") {
    return { tag: settingsTag, paths: [] };
  }
  if (doc && collection === "media") {
    return { tag: `asset:${doc.id}`, paths: [] };
  }
  if (doc && collection === "pages" && doc.slug) {
    paths.add(pagePath(doc.slug));
    if (prior?.slug) {
      paths.add(pagePath(prior.slug));
    }
    const article =
      doc.kind !== "landing" || (prior && prior.kind !== "landing");
    return {
      tag: `${article ? "article" : "entry"}:${doc.id}`,
      paths: [...paths],
    };
  }
  return { tag: contentTag, paths: [] };
}

export function changeTags(change: { tag: string; paths: readonly string[] }) {
  if (change.tag === settingsTag) {
    return [settingsTag];
  }
  const match = /^(?<kind>article|entry|asset):(?<id>[1-9]\d*)$/u.exec(
    change.tag
  );
  if (!match?.groups?.id) {
    return [contentTag];
  }
  const { kind, id } = match.groups;
  if (kind === "asset") {
    return referenceChangeTags("asset", id);
  }
  return [
    ...referenceChangeTags("entry", id),
    sitemapTag,
    ...(kind === "article" ? [latestTag] : []),
    ...change.paths.map(routeTag),
  ];
}
