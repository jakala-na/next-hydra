/* oxlint-disable no-await-in-loop -- Snapshot identities before deleting; reconcile in bounded batches. */
import type { Locale } from "@repo/i18n";
import { locales } from "@repo/i18n/config";
import { createContentIndexer } from "@repo/search-algolia/content-indexer";
import type { ContentIndexMaintenance } from "@repo/search/content-indexer";

import type { Page } from "../payload-types";
import { destination, entries, selection } from "../search/collection";
import { pageIndexing } from "../search/options";
import { indexTracked, markBackfill } from "../search/tracker";
import {
  contentObjectID,
  contentSearchBatchSize,
  contentSearchIndexName,
  isSearchable,
  readPublishedPages,
} from "./content-search";
import type { SearchSelection } from "./content-search";

export interface SearchCleanupOptions extends SearchSelection {
  readonly dryRun?: boolean;
}

const ownedIdentity = (objectID: string) => {
  const match = /^pages:(?<documentId>[1-9]\d*):[^:]+$/u.exec(objectID);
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
          if (isSearchable(page)) {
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
  if (mode === "prune" && !pageIndexing(cms).enabled) {
    return {
      paused: true,
      deleted: 0,
      matched: 0,
      scanned: 0,
      dryRun: options.dryRun ?? false,
    };
  }
  const writer =
    injectedWriter ?? createContentIndexer(contentSearchIndexName());
  // Preserve changes made during the inventory scan and active deliveries.
  const inactive = {
    changedAt: { less_than: new Date().toISOString() },
    claim: { exists: false },
  };
  const result = await removeIndexedContent(
    mode,
    {
      ...writer,
      delete: async (ids) => {
        await writer.delete(ids);
        if (mode === "prune") {
          await cms.db.deleteMany({
            collection: entries.collection,
            where: {
              ...inactive,
              id: { in: ids.map((id) => `${destination()}:${id}`) },
            },
          });
        }
      },
    },
    async (ids, locale) => await readPublishedPages(cms, ids, locale),
    options
  );
  if (!options.dryRun) {
    const where = selection(options.ids);
    if (mode === "clear") {
      delete where.locale;
    } else {
      where.locale = { not_in: [...locales] };
    }
    await cms.db.deleteMany({
      collection: entries.collection,
      where: { ...where, ...inactive },
    });
  }
  return result;
}

export async function reindexContentSearch(
  options: SearchSelection = {},
  injectedWriter?: ContentIndexMaintenance
) {
  const { getCms } = await import("../client");
  const cms = await getCms();
  if (!pageIndexing(cms).enabled) {
    return { paused: true, drained: 0, queued: 0, pruned: 0, remaining: false };
  }
  const writer =
    injectedWriter ?? createContentIndexer(contentSearchIndexName());
  const queued = await markBackfill(cms, options.ids);
  const processed = await indexTracked(cms, options, writer);
  const cleanup = await cleanupContentSearch("prune", options, writer);
  const final = await indexTracked(cms, options, writer);
  return {
    drained: processed.drained + final.drained,
    pruned: cleanup.deleted,
    queued,
    remaining: final.remaining,
  };
}
