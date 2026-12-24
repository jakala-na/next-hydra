import { defaultLocale, locales } from "@repo/i18n/config";
import type { Payload, Where } from "payload";

import { contentSearchIndexName } from "../lib/content-search";
import type { Page, SearchEntry } from "../payload-types";
import { entries, selection } from "./collection";
import { pageIndexing } from "./options";

const distinctPages = {
  ...entries,
  field: "documentId",
  sort: "-documentId",
} as const;

export async function searchSummary(cms: Payload) {
  const where = selection();
  const count = async (status: SearchEntry["status"]) => {
    const { totalDocs } = await cms.count({
      ...entries,
      where: { ...where, status: { equals: status } },
    });
    return totalDocs;
  };
  const [pages, indexed, pending, failed, latest] = await Promise.all([
    cms.findDistinct({ ...distinctPages, where, limit: 1 }),
    count("indexed"),
    count("pending"),
    count("failed"),
    cms.find({
      ...entries,
      where: { ...where, indexedAt: { exists: true } },
      sort: "-indexedAt",
      limit: 1,
      pagination: false,
      select: { indexedAt: true },
    }),
  ]);
  return {
    index: contentSearchIndexName(),
    paused: !pageIndexing(cms).enabled,
    pages: pages.totalDocs,
    indexed,
    pending,
    failed,
    last_indexed: latest.docs[0]?.indexedAt ?? null,
  };
}

interface StatusQuery {
  page: number;
  q: string;
  state: "all" | SearchEntry["status"];
}

async function titleMatches(cms: Payload, q: string) {
  const contains = q.replaceAll(/[\\%_]/gu, "\\$&");
  const matches = await Promise.all(
    locales.map(
      async (locale) =>
        await cms.find({
          collection: "pages",
          locale,
          fallbackLocale: false,
          overrideAccess: true,
          depth: 0,
          select: {},
          pagination: false,
          where: { title: { contains } },
        })
    )
  );
  return [...new Set(matches.flatMap(({ docs }) => docs.map(({ id }) => id)))];
}

const limit = 25;

// Page boundaries must never split a translation group. Resolve exceptions
// first so that one failed locale takes priority over every other locale.
async function pageIds(cms: Payload, { page, q, state }: StatusQuery) {
  const matches = q ? await titleMatches(cms, q) : undefined;
  if (matches?.length === 0) {
    return { total: 0, ids: [] };
  }
  const where = selection(matches);
  const exceptions = async (status: SearchEntry["status"]) => {
    const { values } = await cms.findDistinct({
      ...distinctPages,
      where: { ...where, status: { equals: status } },
    });
    return values.map(({ documentId }) => documentId);
  };
  const [failed, pending] = await Promise.all([
    exceptions("failed"),
    exceptions("pending"),
  ]);
  const failures = new Set(failed);
  const waiting = pending.filter((id) => !failures.has(id));
  const offset = (page - 1) * limit;
  if (state === "failed" || state === "pending") {
    const ids = state === "failed" ? failed : waiting;
    return { total: ids.length, ids: ids.slice(offset, offset + limit) };
  }
  const excluded = [...failed, ...waiting];
  const priority = state === "all" ? excluded : [];
  const ids = priority.slice(offset, offset + limit);
  const indexed: Where = excluded.length
    ? { and: [where, { documentId: { not_in: excluded } }] }
    : where;
  const start = Math.max(0, offset - priority.length);
  const firstPage = Math.floor(start / limit) + 1;
  const read = async (number: number) =>
    await cms.findDistinct({
      ...distinctPages,
      where: indexed,
      page: number,
      limit,
    });
  const first = await read(firstPage);
  ids.push(
    ...first.values
      .slice(start % limit, (start % limit) + limit - ids.length)
      .map((row) => row.documentId)
  );
  if (ids.length < limit && first.hasNextPage) {
    const next = await read(firstPage + 1);
    ids.push(
      ...next.values.slice(0, limit - ids.length).map((row) => row.documentId)
    );
  }
  return { total: priority.length + first.totalDocs, ids };
}

export async function searchStatus(cms: Payload, options?: StatusQuery) {
  const query: StatusQuery = options ?? { page: 1, q: "", state: "all" };
  const [summary, { total, ids }] = await Promise.all([
    searchSummary(cms),
    pageIds(cms, query),
  ]);
  const result = { ...summary, page: query.page, limit, total };
  if (!ids.length) {
    return { ...result, items: [] };
  }
  const [rows, translations] = await Promise.all([
    cms.find({
      ...entries,
      where: selection(ids),
      pagination: false,
      sort: "locale",
    }),
    Promise.all(
      locales.map(async (locale) => {
        const pages = await cms.find({
          collection: "pages",
          locale,
          fallbackLocale: defaultLocale,
          overrideAccess: true,
          depth: 0,
          pagination: false,
          select: { title: true, slug: true, kind: true },
          where: { id: { in: ids } },
        });
        return pages.docs.map((doc) => [`${doc.id}:${locale}`, doc] as const);
      })
    ),
  ]);
  const pages = new Map<string, Pick<Page, "title" | "kind" | "slug">>(
    translations.flat()
  );
  const items = ids.flatMap((id) =>
    rows.docs
      .filter((row) => row.documentId === id)
      .map((row) => {
        const page = pages.get(`${id}:${row.locale}`);
        return {
          document_id: id,
          locale: row.locale,
          status: row.status,
          indexed_at: row.indexedAt ?? null,
          last_error: row.lastError ?? null,
          slug: page?.slug ?? null,
          title: page?.title ?? null,
          kind: page?.kind ?? null,
        };
      })
  );
  return { ...result, items };
}
