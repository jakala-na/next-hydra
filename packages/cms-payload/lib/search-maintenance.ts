/* oxlint-disable no-await-in-loop -- Snapshot identities before deleting; reconcile in bounded batches. */
import type { Locale } from "@repo/i18n";
import { locales } from "@repo/i18n/config";
import { createContentIndexer } from "@repo/search-algolia/content-indexer";
import type { ContentIndexMaintenance } from "@repo/search/content-indexer";

import type { Page } from "../payload-types";
import {
  contentObjectID,
  contentSearchBatchSize,
  contentSearchIndexName,
  processContentSearch,
  queueContentBackfill,
  readPublishedPages,
  withContentSearchLock,
} from "./content-search";
import type { SearchSelection } from "./content-search";

export interface SearchCleanupOptions extends SearchSelection {
  readonly dryRun?: boolean;
}

const ownedIdentity = (objectID: string) => {
  const match = /^payload:pages:(?<documentId>[1-9]\d*):.+$/u.exec(objectID);
  if (!match) {
    return undefined;
  }
  const id = Number(match.groups?.documentId);
  return Number.isSafeInteger(id) ? id : undefined;
};

/** Inventory and current published reads are the maintenance seam, shared by CLI and CMS callers. */
export async function removeIndexedContent(
  mode: "prune" | "clear",
  writer: ContentIndexMaintenance,
  readPublished: (
    ids: readonly number[],
    locale: Locale
  ) => Promise<readonly Page[]>,
  { batchSize = 100, dryRun = false, ids = [] }: SearchCleanupOptions = {}
) {
  const size = contentSearchBatchSize(batchSize);
  const selected = new Set(ids);
  const records = [...new Set(await writer.listObjectIDs())].flatMap(
    (objectID) => {
      const id = ownedIdentity(objectID);
      return id !== undefined && (!selected.size || selected.has(id))
        ? [{ id, objectID }]
        : [];
    }
  );
  let matched = 0;
  for (let offset = 0; offset < records.length; offset += size) {
    const batch = records.slice(offset, offset + size);
    const retained = new Set<string>();
    if (mode === "prune") {
      const pageIds = [...new Set(batch.map((record) => record.id))];
      for (const locale of locales) {
        const pages = await readPublished(pageIds, locale);
        for (const page of pages) {
          if (page._status === "published") {
            retained.add(contentObjectID(page.id, locale));
          }
        }
      }
    }
    const removed = batch
      .filter((record) => !retained.has(record.objectID))
      .map((record) => record.objectID);
    matched += removed.length;
    if (!dryRun && removed.length) {
      await writer.delete(removed);
    }
  }
  return {
    deleted: dryRun ? 0 : matched,
    dryRun,
    matched,
    scanned: records.length,
  };
}

export async function cleanupContentSearch(
  mode: "prune" | "clear",
  options: SearchCleanupOptions = {},
  injectedWriter?: ContentIndexMaintenance
) {
  const { getCms } = await import("../client");
  const cms = await getCms();
  const writer =
    injectedWriter ?? createContentIndexer(contentSearchIndexName());
  const result = await withContentSearchLock(
    cms,
    async () =>
      await removeIndexedContent(
        mode,
        writer,
        async (ids, locale) => await readPublishedPages(cms, ids, locale),
        options
      )
  );
  if (!result) {
    throw new Error(
      "Another Search worker is busy. Retry this maintenance command."
    );
  }
  return result;
}

export async function reindexContentSearch(
  options: SearchSelection = {},
  injectedWriter?: ContentIndexMaintenance
) {
  const writer =
    injectedWriter ?? createContentIndexer(contentSearchIndexName());
  const queued = await queueContentBackfill(options);
  const processed = await processContentSearch(writer, options.batchSize);
  const cleanup = await cleanupContentSearch("prune", options, writer);
  // Publishing/deleting can continue during maintenance. Finish events queued
  // while cleanup held the delivery lock before reporting completion.
  const final = await processContentSearch(writer, options.batchSize);
  return {
    drained: processed.drained + final.drained,
    pruned: cleanup.deleted,
    queued,
    remaining: final.remaining,
  };
}
