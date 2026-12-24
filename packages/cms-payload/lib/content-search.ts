/* oxlint-disable no-await-in-loop -- Published reads and queue reconciliation run in bounded, ordered batches. */
import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

import { convertLexicalToPlaintext } from "@payloadcms/richtext-lexical/plaintext";
import type { Locale } from "@repo/i18n";
import { defaultLocale, locales } from "@repo/i18n/config";
import { createContentIndexer } from "@repo/search-algolia/content-indexer";
import type { ContentIndexer } from "@repo/search/content-indexer";
import type {
  ContentSearchCard,
  ContentSearchDocument,
} from "@repo/search/contract";
import { z } from "zod";

import type { getCms } from "../client";
import type { Page } from "../payload-types";
import { imageProps } from "./media";
import { pagePath } from "./paths";

type MutableContentSearchCard = {
  -readonly [K in keyof ContentSearchCard]: ContentSearchCard[K];
};

export const contentObjectID = (id: number, locale: string) =>
  `payload:pages:${id}:${locale}`;
export function contentSearchBatchSize(value = 100) {
  if (!Number.isInteger(value) || value < 1 || value > 1000) {
    throw new Error("Search batch size must be an integer between 1 and 1000");
  }
  return value;
}
function bodyText(page: Page) {
  if (page.kind === "article") {
    return page.body ? convertLexicalToPlaintext({ data: page.body }) : "";
  }
  return (page.blocks ?? [])
    .flatMap((block) => {
      if (block.blockType === "richText") {
        return [convertLexicalToPlaintext({ data: block.content })];
      }
      const text = [block.title, block.description];
      if (block.blockType === "hero") {
        text.push(
          block.tagline,
          ...(block.links ?? []).map((link) => link.label)
        );
      }
      return text;
    })
    .join(" ");
}

// Count escaped JSON bytes and preserve complete Unicode code points.
function fitText(text: string, budget: number) {
  let end = 0;
  let available = budget;
  for (const character of text) {
    available -= Buffer.byteLength(JSON.stringify(character)) - 2;
    if (available < 0) {
      break;
    }
    end += character.length;
  }
  return text.slice(0, end);
}
const recordBudget = z.coerce
  .number()
  .int()
  .min(1)
  .max(100_000)
  .default(10_000);
export function toContentSearchDocument(
  page: Page,
  locale: Locale
): ContentSearchDocument & { searchText: string } {
  if (page._status !== "published") {
    throw new Error("Only published content may be indexed");
  }
  const bytes = recordBudget.parse(
    process.env.ALGOLIA_MAX_RECORD_BYTES || undefined
  );
  const image = imageProps(page.image);
  const contentCard: MutableContentSearchCard = {
    contentType: page.kind,
    id: String(page.id),
    path: pagePath(page.slug),
    summary: "",
    title: page.title,
  };
  if (page.publishedAt) {
    contentCard.publishedAt = page.publishedAt;
  }
  if (image) {
    contentCard.image = { ...image, altText: "" };
  }
  const document = {
    contentCard,
    locales: [locale],
    objectID: contentObjectID(page.id, locale),
    searchText: "",
  };
  const remaining = () => bytes - Buffer.byteLength(JSON.stringify(document));
  if (remaining() < 0) {
    throw new Error(
      `Payload page ${page.id} exceeds the ${bytes}-byte search record budget.`
    );
  }
  contentCard.summary = fitText(page.summary ?? "", remaining());
  if (image) {
    contentCard.image = {
      ...image,
      altText: fitText(image.altText, remaining()),
    };
  }
  document.searchText = fitText(
    bodyText(page).replaceAll(/\s+/gu, " ").trim(),
    remaining()
  );
  return document;
}

/** Re-reading published state makes autosave, rename and retry events idempotent. */
export async function reconcileContentSearch(
  ids: readonly number[],
  readPublished: (
    ids: readonly number[],
    locale: Locale
  ) => Promise<readonly Page[]>,
  writer: ContentIndexer
) {
  const documents: ContentSearchDocument[] = [];
  const deleted: string[] = [];
  for (const locale of locales) {
    const pages = await readPublished(ids, locale);
    const published = new Map(
      pages
        .filter((page) => page._status === "published")
        .map((page) => [page.id, page])
    );
    for (const id of ids) {
      const page = published.get(id);
      if (page) {
        documents.push(toContentSearchDocument(page, locale));
      } else {
        deleted.push(contentObjectID(id, locale));
      }
    }
  }
  await writer.upsert(documents);
  await writer.delete(deleted);
}

export const contentSearchIndexName = () =>
  process.env.ALGOLIA_CONTENT_INDEX_NAME ??
  `${process.env.ALGOLIA_INDEX_PREFIX ? `${process.env.ALGOLIA_INDEX_PREFIX}--` : ""}content`;

export async function withContentSearchLock<A>(
  cms: Awaited<ReturnType<typeof getCms>>,
  operation: () => Promise<A>
) {
  // One PostgreSQL transaction holds a global delivery lock. It prevents two
  // serverless workers from applying old/new reads to Algolia out of order.
  // Content writes use separate connections and can still enqueue new events.
  const connection = await cms.db.pool.connect();
  try {
    await connection.query("BEGIN");
    const lock = createHash("sha256")
      .update(contentSearchIndexName())
      .digest()
      .readInt32BE();
    const result = await connection.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_xact_lock($1, $2) AS locked",
      [18_740_291, lock]
    );
    if (!result.rows[0]?.locked) {
      return undefined;
    }
    return await operation();
  } finally {
    // This transaction only owns the advisory lock. Confirm external writes
    // before acknowledging events; a failure leaves its batch available.
    try {
      await connection.query("ROLLBACK");
    } finally {
      connection.release();
    }
  }
}

export async function readPublishedPages(
  cms: Awaited<ReturnType<typeof getCms>>,
  documentIds: readonly number[],
  locale: Locale
) {
  const pages = await cms.find({
    collection: "pages",
    depth: 1,
    draft: false,
    fallbackLocale: defaultLocale,
    limit: documentIds.length,
    locale,
    overrideAccess: false,
    user: null,
    where: { id: { in: [...documentIds] } },
  });
  return pages.docs;
}

export async function drainContentSearch(
  injectedWriter?: ContentIndexer,
  batchSize = 100
) {
  const size = contentSearchBatchSize(batchSize);
  const { getCms } = await import("../client");
  const cms = await getCms();
  const events = await cms.count({
    collection: "search-events",
    overrideAccess: true,
  });
  if (!events.totalDocs) {
    return { drained: 0, remaining: false };
  }
  const writer =
    injectedWriter ?? createContentIndexer(contentSearchIndexName());
  const result = await withContentSearchLock(cms, async () => {
    // Read the batch after acquiring the lock: a previous worker may already
    // have acknowledged the initially observed events.
    const batch = await cms.find({
      collection: "search-events",
      limit: size,
      overrideAccess: true,
      sort: "id",
    });
    const ids = [...new Set(batch.docs.map((event) => event.documentId))];
    if (ids.length) {
      await reconcileContentSearch(
        ids,
        async (documentIds, locale) =>
          await readPublishedPages(cms, documentIds, locale),
        writer
      );
      await cms.delete({
        collection: "search-events",
        overrideAccess: true,
        where: { id: { in: batch.docs.map((event) => event.id) } },
      });
    }
    const pending = await cms.count({
      collection: "search-events",
      overrideAccess: true,
    });
    return { drained: batch.docs.length, remaining: pending.totalDocs > 0 };
  });
  return result ?? { drained: 0, remaining: true };
}

export async function processContentSearch(
  injectedWriter?: ContentIndexer,
  batchSize = 100
) {
  let drained = 0;
  let blockedSince = Date.now();
  while (true) {
    const result = await drainContentSearch(injectedWriter, batchSize);
    drained += result.drained;
    if (!result.remaining) {
      return { drained, remaining: false };
    }
    if (result.drained) {
      blockedSince = Date.now();
    } else {
      if (Date.now() - blockedSince >= 30_000) {
        throw new Error(
          "Another Search worker is busy. Pending events remain; retry cms search process."
        );
      }
      await wait(100);
    }
  }
}

export interface SearchSelection {
  readonly ids?: readonly number[];
  readonly batchSize?: number;
}

export async function queueContentBackfill({
  ids = [],
  batchSize = 100,
}: SearchSelection = {}) {
  const size = contentSearchBatchSize(batchSize);
  const { getCms } = await import("../client");
  const cms = await getCms();
  let lastId = 0;
  let more = true;
  let queued = 0;
  const enqueue = async (id: number) => {
    await cms.create({
      collection: "search-events",
      data: { documentId: id },
      overrideAccess: true,
    });
    queued += 1;
  };
  if (ids.length) {
    // Missing selected IDs still need an event to reconcile failed deletions.
    for (const id of new Set(ids)) {
      await enqueue(id);
    }
    return queued;
  }
  while (more) {
    const result = await cms.find({
      collection: "pages",
      depth: 0,
      limit: size,
      overrideAccess: true,
      sort: "id",
      where: { id: { greater_than: lastId } },
    });
    for (const entry of result.docs) {
      await enqueue(entry.id);
      lastId = entry.id;
    }
    more = result.hasNextPage;
  }
  return queued;
}
