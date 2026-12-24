import { defaultLocale, locales } from "@repo/i18n/config";
import type { ContentIndexMaintenance } from "@repo/search/content-indexer";
import { describe, expect, it, vi } from "vitest";

import type { Page } from "../payload-types";
import { contentObjectID } from "./content-search";
import { removeIndexedContent } from "./search-maintenance";

const page: Page = {
  _status: "published",
  createdAt: "2026-10-02T00:00:00Z",
  id: 9,
  kind: "article",
  slug: "guide",
  title: "Published guide",
  updatedAt: "2026-10-02T00:00:00Z",
};
const inventory = [
  ...locales.slice(0, 2).map((locale) => contentObjectID(9, locale)),
  "pages:9:obsolete",
  contentObjectID(10, defaultLocale),
  contentObjectID(11, defaultLocale),
  "authors:9:en-US",
  "product:9",
  "pages:invalid:en-US",
];
const fixture = () => ({
  delete: vi
    .fn<ContentIndexMaintenance["delete"]>()
    .mockResolvedValue(undefined),
  listObjectIDs: vi
    .fn<ContentIndexMaintenance["listObjectIDs"]>()
    .mockResolvedValue(inventory),
  upsert: vi
    .fn<ContentIndexMaintenance["upsert"]>()
    .mockResolvedValue(undefined),
});

describe("CMS Search maintenance", () => {
  it("rejects invalid batches for direct CMS callers before reading or changing the index", async () => {
    const writer = fixture();
    await expect(
      removeIndexedContent(
        "clear",
        writer,
        async () => await Promise.resolve([]),
        {
          batchSize: 0,
        }
      )
    ).rejects.toThrow("Search batch size");
    expect(writer.listObjectIDs).not.toHaveBeenCalled();
    expect(writer.delete).not.toHaveBeenCalled();
  });

  it("prunes missed deletions, unpublished content and removed locales, preserving foreign records", async () => {
    const writer = fixture();
    const read = vi
      .fn<Parameters<typeof removeIndexedContent>[2]>()
      .mockResolvedValue([page, { ...page, _status: "draft", id: 10 }]);
    const result = await removeIndexedContent("prune", writer, read, {
      batchSize: 2,
    });
    expect(result).toEqual({
      deleted: 3,
      dryRun: false,
      matched: 3,
      scanned: Math.min(2, locales.length) + 3,
    });
    expect(writer.delete.mock.calls.flatMap(([ids]) => ids)).toEqual(
      expect.arrayContaining([
        contentObjectID(10, defaultLocale),
        contentObjectID(11, defaultLocale),
        "pages:9:obsolete",
      ])
    );
  });

  it("prunes opted-out translations even while the page is published", async () => {
    const writer = fixture();
    const id = contentObjectID(page.id, defaultLocale);
    writer.listObjectIDs.mockResolvedValue([id]);
    await removeIndexedContent(
      "prune",
      writer,
      async () =>
        await Promise.resolve([{ ...page, includeInInternalSearch: false }])
    );
    expect(writer.delete).toHaveBeenCalledWith([id]);
  });

  it("reports selected clear records without deleting or reading CMS content in dry run", async () => {
    const writer = fixture();
    const read = vi.fn<Parameters<typeof removeIndexedContent>[2]>();
    const result = await removeIndexedContent("clear", writer, read, {
      dryRun: true,
      ids: [9],
    });
    expect(result).toEqual({
      deleted: 0,
      dryRun: true,
      matched: Math.min(2, locales.length) + 1,
      scanned: Math.min(2, locales.length) + 1,
    });
    expect(writer.delete).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it("clears only owned records in bounded confirmed batches, without changing CMS entries", async () => {
    const writer = fixture();
    const read = vi.fn<Parameters<typeof removeIndexedContent>[2]>();
    const result = await removeIndexedContent("clear", writer, read, {
      batchSize: 2,
    });
    expect(result.deleted).toBe(Math.min(2, locales.length) + 3);
    expect(
      writer.delete.mock.calls.every(([ids]) => ids.length <= 2)
    ).toBeTruthy();
    expect(writer.delete.mock.calls.flatMap(([ids]) => ids)).not.toContain(
      "product:9"
    );
    expect(read).not.toHaveBeenCalled();
    expect(writer.upsert).not.toHaveBeenCalled();
  });

  it("does not report success when a deletion fails", async () => {
    const writer = fixture();
    writer.delete.mockRejectedValueOnce(new Error("Delivery unavailable"));
    await expect(
      removeIndexedContent(
        "clear",
        writer,
        async () => await Promise.resolve([]),
        {
          batchSize: 2,
        }
      )
    ).rejects.toThrow("Delivery unavailable");
    expect(writer.delete).toHaveBeenCalledOnce();
  });
});
