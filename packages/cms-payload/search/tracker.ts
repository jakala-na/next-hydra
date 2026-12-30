/* oxlint-disable no-await-in-loop -- Preserve transaction order and bound worker batches. */
import { createHash, randomUUID } from "node:crypto";

import { locales } from "@repo/i18n/config";
import { createContentIndexer } from "@repo/search-algolia/content-indexer";
import type { ContentIndexer } from "@repo/search/content-indexer";
import type { Payload, PayloadRequest, Where } from "payload";

import {
  contentObjectID,
  contentSearchBatchSize,
  contentSearchIndexName,
  isSearchable,
  readPublishedPages,
  reconcileContentSearch,
} from "../lib/content-search";
import type { SearchSelection } from "../lib/content-search";
import { deliveryCandidates } from "../lib/delivery-context";
import type { SearchEntry } from "../payload-types";
import { destination, entries, selection } from "./collection";
import { pageIndexing } from "./options";

export { searchStatus } from "./status";

const { collection } = entries;
const key = (row: Pick<SearchEntry, "documentId" | "locale">) =>
  contentObjectID(row.documentId, row.locale);

// Like Payload's database KV adapter, use collection upserts. Stable IDs let
// concurrent first writes target the same document. Preserve in-flight claims.
async function mark(
  cms: Payload,
  documentId: number,
  locale: string,
  req?: PayloadRequest
) {
  const target = destination();
  const id = `${target}:${contentObjectID(documentId, locale)}`;
  const data = {
    id,
    destination: target,
    documentId,
    locale,
    revision: randomUUID(),
    status: "pending",
    changedAt: new Date().toISOString(),
    lastError: null,
    ...(req ? {} : { fingerprint: null }),
  } satisfies SearchEntry;
  const write = {
    collection,
    data,
    req,
    where: { id: { equals: id } },
  };
  // Lock and update an existing identity in one statement. A withdrawal
  // finishing concurrently may have removed it, in which case insert it.
  const updated: unknown = await cms.db.updateOne({
    ...write,
    options: { atomic: true },
  });
  if (updated === null) {
    await cms.db.upsert({ ...write, returning: false });
  }
}

export async function markChanged(req: PayloadRequest, ids: readonly number[]) {
  if (!ids.length) {
    return;
  }
  const cms = req.payload;
  const { enabled, where } = pageIndexing(cms);
  if (!enabled) {
    return;
  }
  const tracked = await cms.find({
    ...entries,
    req,
    where: selection(ids),
    pagination: false,
    select: { documentId: true, locale: true },
  });
  const targets = new Set(tracked.docs.map(key));
  // Use the same transaction for every locale without changing the editor's
  // request locale. Withdrawals need work only when previously tracked.
  for (const locale of locales) {
    const published = await cms.find({
      collection: "pages",
      req: { transactionID: req.transactionID },
      overrideAccess: true,
      locale,
      fallbackLocale: false,
      depth: 0,
      pagination: false,
      select: { _status: true, includeInInternalSearch: true },
      where: {
        id: { in: [...ids] },
        ...where,
      },
    });
    for (const page of published.docs) {
      if (isSearchable(page)) {
        targets.add(contentObjectID(page.id, locale));
      }
    }
  }
  const candidates = deliveryCandidates.getStore();
  for (const id of ids) {
    for (const locale of locales) {
      if (targets.has(contentObjectID(id, locale))) {
        await mark(cms, id, locale, req);
        candidates?.add(id);
      }
    }
  }
}

export async function markBackfill(cms: Payload, ids?: readonly number[]) {
  const { enabled, where } = pageIndexing(cms);
  if (!enabled) {
    return 0;
  }
  const selected = new Set(ids);
  if (!selected.size) {
    const [pages, tracked] = await Promise.all([
      cms.find({
        collection: "pages",
        depth: 0,
        overrideAccess: true,
        where,
        select: {},
        pagination: false,
      }),
      cms.findDistinct({ ...entries, field: "documentId", where: selection() }),
    ]);
    for (const page of pages.docs) {
      selected.add(page.id);
    }
    for (const entry of tracked.values) {
      selected.add(entry.documentId);
    }
  }
  for (const id of selected) {
    for (const locale of locales) {
      await mark(cms, id, locale);
    }
  }
  return selected.size * locales.length;
}

interface Options extends SearchSelection {
  mode?: "pending" | "failed" | "all";
}

const scope = (options: Options): Where => ({
  ...selection(options.ids),
  status:
    options.mode && options.mode !== "all"
      ? { equals: options.mode }
      : { not_equals: "indexed" },
});

// Payload's upload sessions use atomic updateOne for the same lease pattern.
// Only the winning worker may publish or acknowledge a given revision.
async function claimRows(cms: Payload, token: string, options: Options) {
  const now = new Date();
  const where: Where = {
    ...scope(options),
    or: [
      { claim: { exists: false } },
      { expiresAt: { less_than: now.toISOString() } },
    ],
  };
  const { docs } = await cms.find({
    ...entries,
    where,
    sort: ["changedAt", "id"],
    pagination: false,
    limit: contentSearchBatchSize(options.batchSize),
  });
  const claimed: SearchEntry[] = [];
  for (const row of docs) {
    const result: unknown = await cms.db.updateOne({
      collection,
      options: { atomic: true },
      where: {
        ...where,
        id: { equals: row.id },
        revision: { equals: row.revision },
      },
      data: {
        claim: token,
        expiresAt: new Date(now.getTime() + 300_000).toISOString(),
        ...(row.claim ? { fingerprint: null } : {}),
      },
    });
    if (result !== null && result !== undefined) {
      claimed.push(row.claim ? { ...row, fingerprint: null } : row);
    }
  }
  return claimed;
}

async function finish(
  cms: Payload,
  token: string,
  rows: SearchEntry[],
  hashes: Map<string, string>,
  errorFor: (id: string) => string | undefined
) {
  for (const row of rows) {
    const error = errorFor(key(row));
    const owner = { id: { equals: row.id }, claim: { equals: token } };
    const where = { ...owner, revision: { equals: row.revision } };
    const hash = hashes.get(key(row));
    if (!error && !hash) {
      // Keep a deleted identity until the provider has confirmed removal.
      await cms.db.deleteMany({ collection, where });
    } else {
      const saved: unknown = await cms.db.updateOne({
        collection,
        options: { atomic: true },
        where,
        data: {
          claim: null,
          expiresAt: null,
          lastError: error ?? null,
          status: error ? "failed" : "indexed",
          fingerprint: error ? null : hash,
          ...(!error && hash !== row.fingerprint
            ? { indexedAt: new Date().toISOString() }
            : {}),
        },
      });
      if (saved !== null && saved !== undefined) {
        continue;
      }
    }
    // A newer save superseded this delivery. Leave it pending and force a
    // rewrite even if the editor restored the previous fingerprint.
    await cms.db.updateOne({
      collection,
      options: { atomic: true },
      where: owner,
      data: { claim: null, expiresAt: null, fingerprint: null },
    });
  }
}

export function fingerprintWriter(
  writer: ContentIndexer,
  previous: ReadonlyMap<string, string | null>,
  hashes: Map<string, string>
): ContentIndexer {
  return {
    delete: async (ids) => {
      if (ids.length) {
        await writer.delete(ids);
      }
    },
    upsert: async (documents) => {
      const changes = documents.filter((document) => {
        const hash = createHash("sha256")
          .update(JSON.stringify(document))
          .digest("hex");
        hashes.set(document.objectID, hash);
        return previous.get(document.objectID) !== hash;
      });
      if (changes.length) {
        await writer.upsert(changes);
      }
    },
  };
}

export async function indexTracked(
  cms: Payload,
  options: Options = {},
  injected?: ContentIndexer
) {
  if (!pageIndexing(cms).enabled) {
    return { drained: 0, remaining: false, paused: true };
  }
  let drained = 0;
  while (true) {
    const token = randomUUID();
    const rows = await claimRows(cms, token, options);
    if (!rows.length) {
      break;
    }
    let oversized: ReadonlySet<string>;
    try {
      const writer = injected ?? createContentIndexer(contentSearchIndexName());
      const hashes = new Map<string, string>();
      oversized = await reconcileContentSearch(
        [...new Set(rows.map((row) => row.documentId))],
        async (ids, locale) => await readPublishedPages(cms, ids, locale),
        fingerprintWriter(
          writer,
          new Map(rows.map((row) => [key(row), row.fingerprint ?? null])),
          hashes
        ),
        new Set(rows.map(key))
      );
      await finish(cms, token, rows, hashes, (id) =>
        oversized.has(id) ? "Record exceeds search byte budget" : undefined
      );
      drained += rows.length - oversized.size;
    } catch (error) {
      // A partially completed remote batch must be replayed even when a later
      // editorial change restores an older representation.
      const reason =
        "Indexing failed. Retry or check the search service configuration.";
      await finish(cms, token, rows, new Map(), () => reason);
      throw new Error(reason, { cause: error });
    }
    if (oversized.size) {
      throw new Error("One or more records exceed the search byte budget.");
    }
  }
  const check = await cms.count({ ...entries, where: scope(options) });
  return { drained, remaining: check.totalDocs > 0 };
}

export async function drainContentSearch(ids?: readonly number[]) {
  const { getCms } = await import("../client");
  const cms = await getCms();
  // Imports drain the full pending set. Leave it untouched until Search is provisioned.
  if (
    !ids &&
    (!process.env.ALGOLIA_APPLICATION_ID ||
      !process.env.ALGOLIA_CONTENT_WRITE_API_KEY)
  ) {
    cms.logger.warn(
      "Search delivery deferred. Configure the Content writer and run cms search reindex."
    );
    return { drained: 0, remaining: true };
  }
  return await indexTracked(cms, {
    ids,
    mode: "pending",
  });
}
