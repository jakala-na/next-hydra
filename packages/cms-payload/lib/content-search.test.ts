import { defaultLocale, locales } from "@repo/i18n/config";
import type { ContentIndexer } from "@repo/search/content-indexer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { lexical } from "../cli/profile";
import type { Page } from "../payload-types";
import {
  contentObjectID,
  reconcileContentSearch,
  toContentSearchDocument,
} from "./content-search";

const page: Page = {
  _status: "published",
  createdAt: "2026-10-02T00:00:00Z",
  id: 9,
  kind: "article",
  slug: "articles/guide",
  summary: "Published advice",
  title: "A practical guide",
  updatedAt: "2026-10-02T00:00:00Z",
};
const writer = {
  delete: vi.fn<ContentIndexer["delete"]>().mockResolvedValue(undefined),
  upsert: vi.fn<ContentIndexer["upsert"]>().mockResolvedValue(undefined),
};
const publishedReader = (pages: readonly Page[]) =>
  vi
    .fn<Parameters<typeof reconcileContentSearch>[1]>()
    .mockResolvedValue(pages);

describe("Published content reconciliation", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllEnvs());

  it("indexes visible copy from the current content kind only", () => {
    const body = lexical([
      {
        type: "paragraph",
        children: [{ text: "Hydraulic " }, { text: "pump", marks: ["bold"] }],
      },
    ]);
    const article = toContentSearchDocument({ ...page, body }, defaultLocale);
    expect(article.searchText).toBe("Hydraulic pump");
    const landing = toContentSearchDocument(
      {
        ...page,
        kind: "landing",
        body,
        blocks: [
          {
            blockType: "hero",
            title: "Rental",
            links: [{ label: "Browse", url: "/unrelated" }],
          },
          {
            blockType: "richText",
            content: lexical([
              { type: "paragraph", children: [{ text: "Bulldozers" }] },
            ]),
          },
        ],
      },
      defaultLocale
    );
    expect(landing.searchText).toBe("Rental Browse Bulldozers");
  });
  it("keeps the card and fits escaped Unicode text within the serialized record budget", () => {
    const base = Buffer.byteLength(
      JSON.stringify(toContentSearchDocument(page, defaultLocale))
    );
    const budget = base + 7;
    vi.stubEnv("ALGOLIA_MAX_RECORD_BYTES", String(budget));
    const body = lexical([
      { type: "paragraph", children: [{ text: '"🚜🚜' }] },
    ]);
    const record = toContentSearchDocument({ ...page, body }, defaultLocale);
    expect(record.searchText).toBe('"🚜');
    expect(record.contentCard.summary).toBe(page.summary);
    expect(Buffer.byteLength(JSON.stringify(record))).toBeLessThanOrEqual(
      budget
    );
    vi.stubEnv("ALGOLIA_MAX_RECORD_BYTES", "1");
    expect(() => toContentSearchDocument(page, defaultLocale)).toThrow(
      /budget/u
    );
  });

  it("projects one record per regional locale with a path localized by the Search UI", async () => {
    await reconcileContentSearch([9], publishedReader([page]), writer);
    const document = writer.upsert.mock.calls[0]?.[0].find(
      (entry) => entry.objectID === contentObjectID(9, defaultLocale)
    );
    expect(document?.contentCard.path).toBe("/articles/guide");
    expect(document?.locales).toEqual([defaultLocale]);
    expect(writer.upsert.mock.calls[0]?.[0]).toHaveLength(locales.length);
    expect(writer.delete).toHaveBeenCalledWith([]);
  });

  it("removes deleted, unpublished and draft-only content", async () => {
    await reconcileContentSearch(
      [9, 10],
      publishedReader([{ ...page, _status: "draft" }]),
      writer
    );
    expect(writer.upsert).toHaveBeenCalledWith([]);
    expect(writer.delete).toHaveBeenCalledWith(
      expect.arrayContaining([
        contentObjectID(9, defaultLocale),
        contentObjectID(10, defaultLocale),
      ])
    );
    expect(() =>
      toContentSearchDocument({ ...page, _status: "draft" }, defaultLocale)
    ).toThrow("Only published content may be indexed");
  });

  it("replaces the existing record identity when a path changes", async () => {
    await reconcileContentSearch(
      [9],
      publishedReader([{ ...page, slug: "articles/renamed" }]),
      writer
    );
    const document = writer.upsert.mock.calls[0]?.[0].find(
      (entry) => entry.objectID === contentObjectID(9, defaultLocale)
    );
    expect(document?.contentCard.path).toBe("/articles/renamed");
  });

  it("propagates delivery failure so the caller cannot acknowledge its queue batch", async () => {
    writer.upsert.mockRejectedValueOnce(new Error("unavailable"));
    await expect(
      reconcileContentSearch([9], publishedReader([page]), writer)
    ).rejects.toThrow("unavailable");
    expect(writer.delete).not.toHaveBeenCalled();
  });
});
