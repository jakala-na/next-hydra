import type { ContentWrite } from "@repo/search-algolia/content-indexer";

import { graphql } from "../graphql";
import { fetchGraphql } from "../lib/graphql";
import type { GraphqlTarget } from "../lib/graphql";
import { contentTypes, mapEntry, objectID, searchFields } from "./mappings";
import type { ContentType } from "./mappings";

const single = graphql(
  `
    query SearchEntry($id: String!, $locale: String!) {
      entryCollection(
        where: { sys: { id: $id } }
        locale: $locale
        preview: false
        limit: 1
      ) {
        items {
          ...SearchFields
        }
      }
    }
  `,
  [searchFields]
);

const page = graphql(
  `
    query SearchPage($article: Boolean!, $skip: Int!, $locale: String!) {
      articles: articleCollection(
        locale: $locale
        preview: false
        order: sys_id_ASC
        skip: $skip
        limit: 50
      ) @include(if: $article) {
        total
        items {
          ...SearchFields
        }
      }
      pages: landingPageCollection(
        locale: $locale
        preview: false
        order: sys_id_ASC
        skip: $skip
        limit: 50
      ) @skip(if: $article) {
        total
        items {
          ...SearchFields
        }
      }
    }
  `,
  [searchFields]
);

interface IndexReport {
  upserts: number;
  deletes: number;
  taskID?: number;
}

type IndexTarget = GraphqlTarget & {
  homepage: string;
  locales: readonly string[];
  maxRecordBytes: number;
};

interface EntrySelection {
  entry: string;
  event?: "publish" | "unpublish";
  timestamp?: string;
  statuses?: Record<string, "published" | "changed" | "draft">;
}

// A fieldless unpublish can arrive while Delivery still serves the old version.
// Allow one normal Contentful retry before treating mixed results as a partial withdrawal.
const unpublishGraceMs = 10_000;

async function readEntry(target: IndexTarget, id: string, locale: string) {
  const data = await fetchGraphql(target, single, { id, locale }, false, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const items = data.entryCollection?.items;
  if (!items || items.length > 1 || (items.length && items[0]?.sys.id !== id)) {
    throw new Error("Invalid Contentful entry response.");
  }
  return { locale, entry: items[0] ?? undefined };
}

// A publish can change another locale's fallback fields. Resolve every locale
// before submitting a single batch so a failed read cannot cause partial writes.
async function entryChanges(
  target: IndexTarget,
  { entry: id, event, timestamp, statuses }: EntrySelection
) {
  const results: Awaited<ReturnType<typeof readEntry>>[] = [];
  const concurrency = 4;
  for (let i = 0; i < target.locales.length; i += concurrency) {
    const group = target.locales.slice(i, i + concurrency);
    // oxlint-disable-next-line no-await-in-loop -- Bound parallel reads for large sites.
    const entries = await Promise.all(
      group.map(async (locale) => await readEntry(target, id, locale))
    );
    results.push(...entries);
  }

  // The event timestamp belongs to the entry. Unchanged translations can
  // legitimately have an older publication date than the changed locale.
  const visible = results.filter(({ entry }) => entry !== undefined);
  const eventTime = timestamp ? Date.parse(timestamp) : undefined;
  const recentUnpublish =
    event === "unpublish" &&
    eventTime !== undefined &&
    Date.now() - eventTime < unpublishGraceMs;
  if (
    event === "publish" &&
    (!visible.length ||
      (eventTime !== undefined &&
        !visible.some(
          ({ entry }) =>
            !!entry?.sys.publishedAt &&
            Date.parse(entry.sys.publishedAt) >= eventTime
        )))
  ) {
    throw new Error("Publication is not visible yet.");
  }

  const changes: ContentWrite[] = [];
  for (const { locale, entry } of results) {
    const scope = { ...target, locale };
    const status = statuses?.[locale];
    if (!entry) {
      if (status === "published" || status === "changed") {
        throw new Error(`Publication is not visible yet for ${locale}.`);
      }
      // An unqualified publish alone cannot confirm another locale's removal.
      if (event !== "publish" || status === "draft") {
        changes.push({
          action: "deleteObject",
          body: { objectID: objectID(scope, id) },
        });
      }
      continue;
    }
    const newer =
      eventTime !== undefined &&
      !!entry.sys.publishedAt &&
      Date.parse(entry.sys.publishedAt) > eventTime;
    if (status === "draft" && !newer) {
      throw new Error(`Removal is not visible yet for ${locale}.`);
    }
    if (event === "unpublish") {
      // Keep published siblings and any translation republished after the event.
      // An already absent sibling is not proof the withdrawal has propagated.
      if (
        !newer &&
        !status &&
        (visible.length === results.length || recentUnpublish)
      ) {
        throw new Error("Removal is not visible yet.");
      }
      continue;
    }
    const change = mapEntry(scope, entry);
    if (change) {
      changes.push(change);
    }
  }
  return changes;
}

export async function indexContent(
  target: IndexTarget,
  selection: EntrySelection | { type?: ContentType },
  write?: (changes: ContentWrite[]) => Promise<number>
) {
  const report: IndexReport = {
    deletes: 0,
    upserts: 0,
  };
  async function submit(changes: ContentWrite[]) {
    if (!changes.length) {
      return;
    }
    if (write) {
      report.taskID = await write(changes);
    }
    for (const change of changes) {
      if (change.action === "deleteObject") {
        report.deletes += 1;
      } else {
        report.upserts += 1;
      }
    }
  }
  if ("entry" in selection) {
    await submit(await entryChanges(target, selection));
    return report;
  }
  const types = selection.type ? [selection.type] : contentTypes;
  const scans = target.locales.flatMap((locale) =>
    types.map((type) => ({ locale, type }))
  );
  // Each locale has its own set of published IDs and pagination offsets.
  for (const { locale, type } of scans) {
    let skip = 0;
    let total = 0;
    do {
      // oxlint-disable-next-line no-await-in-loop -- Fetch the next published page after committing this one.
      const data = await fetchGraphql(
        target,
        page,
        { article: type === "article", locale, skip },
        false,
        { cache: "no-store", signal: AbortSignal.timeout(20_000) }
      );
      const collection = type === "article" ? data.articles : data.pages;
      if (
        !collection ||
        (!collection.items.length && skip < collection.total)
      ) {
        throw new Error(`Incomplete Contentful ${type} collection.`);
      }
      const offset = skip;
      const changes = collection.items.map((item) => {
        const change = item && mapEntry({ ...target, locale }, item);
        if (!change) {
          throw new Error(
            `Invalid Contentful ${type} entry at offset ${offset}.`
          );
        }
        return change;
      });
      // oxlint-disable-next-line no-await-in-loop -- Wait for the current Algolia batch.
      await submit(changes);
      skip += changes.length;
      ({ total } = collection);
    } while (skip < total);
  }
  return report;
}
