import { BLOCKS } from "@contentful/rich-text-types";
import type { Block, Inline, Text } from "@contentful/rich-text-types";
import { z } from "zod";

import type { VariablesOf } from "../graphql";
import type { Body, PageEntry, Reference, References } from "./content";
import { readDocument } from "./fields";
import type { referencesQuery } from "./page-query";

export const maxEmbedDepth = 4;
const target = z.object({
  sys: z.object({ id: z.string(), linkType: z.enum(["Asset", "Entry"]) }),
});
export function referenceTarget(node: Block | Inline) {
  return target.safeParse(node.data.target).data?.sys;
}

export function bodyTargets(body: Body, depth: number) {
  const targets: z.infer<typeof target>["sys"][] = [];
  function visit(nodes: (Block | Inline | Text)[]) {
    for (const node of nodes) {
      if (
        node.nodeType === "text" ||
        (depth >= maxEmbedDepth && node.nodeType === BLOCKS.EMBEDDED_ENTRY)
      ) {
        continue;
      }
      if ("target" in node.data) {
        const ref = referenceTarget(node);
        if (ref) {
          targets.push(ref);
        }
      }
      visit(node.content);
    }
  }
  visit(readDocument(body)?.content ?? []);
  return targets;
}

type Batch = Pick<VariablesOf<typeof referencesQuery>, "entries" | "assets">;
type FetchBatch = (ids: Batch) => Promise<References>;

// Requesting links under every block in the landing page query exceeds
// Contentful's query complexity limit. Only fetch IDs used by each layer.
export async function loadReferences(page: PageEntry, fetchBatch: FetchBatch) {
  const references: Reference[] = [];
  const seen = new Set<string>();
  let pending: Batch = { assets: [], entries: [] };

  function collect(body: Body, depth: number) {
    for (const ref of bodyTargets(body, depth)) {
      const key = `${ref.linkType}:${ref.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        const ids = ref.linkType === "Asset" ? pending.assets : pending.entries;
        ids.push(ref.id);
      }
    }
  }

  const roots =
    page.__typename === "Article"
      ? [page]
      : (page.componentsCollection?.items ?? []);
  for (const root of roots) {
    if (root && "body" in root) {
      collect(root.body, 0);
    }
  }

  for (
    let depth = 1;
    pending.entries.length || pending.assets.length;
    depth += 1
  ) {
    const { entries, assets } = pending;
    pending = { assets: [], entries: [] };
    for (
      let offset = 0;
      offset < Math.max(entries.length, assets.length);
      offset += 100
    ) {
      // oxlint-disable-next-line no-await-in-loop -- Each layer discovers the next IDs. Serialize batches to respect the preview API rate limit.
      const batch = await fetchBatch({
        assets: assets.slice(offset, offset + 100),
        entries: entries.slice(offset, offset + 100),
      });
      for (const ref of [
        ...(batch.entryCollection?.items ?? []),
        ...(batch.assetCollection?.items ?? []),
      ]) {
        if (ref && "sys" in ref) {
          references.push(ref);
          if ("body" in ref && depth <= maxEmbedDepth) {
            collect(ref.body, depth);
          }
        }
      }
    }
  }
  return references;
}
