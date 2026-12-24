import { defaultLocale, locales } from "@repo/i18n/config";
import type { ContentIndexer } from "@repo/search/content-indexer";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
