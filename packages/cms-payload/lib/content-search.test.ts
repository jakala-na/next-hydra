import { defaultLocale, locales } from "@repo/i18n/config";
import type { ContentIndexer } from "@repo/search/content-indexer";
import { decodeContentSearchHit } from "@repo/search/contract";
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

  it("uses the focal crop for articles and the source dimensions for other search results", () => {
    const bucket = "https://media.example.org/public";
    vi.stubEnv("PAYLOAD_STORAGE", "s3");
    vi.stubEnv("S3_PUBLIC_URL", `${bucket}/`);
    vi.stubEnv("DATABASE_URI", "postgresql://localhost/editorial");
    vi.stubEnv("PAYLOAD_PUBLIC_URL", "https://site.example.org");
    vi.stubEnv(
      "PAYLOAD_SECRET",
      "test-only-secret-with-at-least-32-characters"
    );
    const image = {
      alt: "A hydraulic pump",
      createdAt: page.createdAt,
      id: 15,
      updatedAt: page.updatedAt,
      url: `${bucket}/original.webp`,
      width: 1700,
      height: 950,
    };
    const card = { url: `${bucket}/cropped.webp`, width: 1520, height: 950 };
    const media = { ...image, variants: { card } };
    const hit = (kind: Page["kind"]) =>
      decodeContentSearchHit(
        toContentSearchDocument({ ...page, kind, image: media }, defaultLocale)
      );
    expect(hit("article").contentCard.image).toEqual({
      ...card,
      altText: image.alt,
    });
    expect(hit("landing").contentCard.image).toEqual({
      altText: image.alt,
      height: image.height,
      url: image.url,
      width: image.width,
    });
  });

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

  it("isolates oversized translations while delivering valid changes and withdrawals", async () => {
    vi.stubEnv("ALGOLIA_MAX_RECORD_BYTES", "500");
    const oversized = await reconcileContentSearch(
      [page.id, 10, 11],
      async (_ids, locale) =>
        await Promise.resolve([
          page,
          {
            ...page,
            id: 10,
            title: locale === defaultLocale ? "x".repeat(501) : "Guide",
          },
        ]),
      writer
    );
    expect([...oversized]).toEqual([contentObjectID(10, defaultLocale)]);
    expect(writer.upsert.mock.calls[0]?.[0].map((doc) => doc.objectID)).toEqual(
      locales.flatMap((locale) =>
        (locale === defaultLocale ? [page.id] : [page.id, 10]).map((id) =>
          contentObjectID(id, locale)
        )
      )
    );
    expect(writer.delete).toHaveBeenCalledWith(
      locales.map((locale) => contentObjectID(11, locale))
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
    ).toThrow(/Only published/u);
  });

  it("withdraws only the opted-out translation and restores it when re-enabled", async () => {
    const excluded = { ...page, includeInInternalSearch: false };
    await reconcileContentSearch(
      [page.id],
      async (_ids, locale) =>
        await Promise.resolve([locale === defaultLocale ? excluded : page]),
      writer
    );
    const id = contentObjectID(page.id, defaultLocale);
    expect(writer.delete).toHaveBeenCalledWith([id]);
    expect(
      writer.upsert.mock.calls[0]?.[0].map((record) => record.objectID)
    ).toEqual(
      locales
        .filter((locale) => locale !== defaultLocale)
        .map((locale) => contentObjectID(page.id, locale))
    );
    expect(() => toContentSearchDocument(excluded, defaultLocale)).toThrow(
      /internal search/u
    );
    await reconcileContentSearch(
      [page.id],
      publishedReader([{ ...page, includeInInternalSearch: true }]),
      writer
    );
    expect(writer.upsert).toHaveBeenLastCalledWith(
      expect.arrayContaining([expect.objectContaining({ objectID: id })])
    );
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

  it("propagates delivery failure so the caller cannot acknowledge an unsuccessful delivery", async () => {
    writer.upsert.mockRejectedValueOnce(new Error("unavailable"));
    await expect(
      reconcileContentSearch([9], publishedReader([page]), writer)
    ).rejects.toThrow("unavailable");
    expect(writer.delete).not.toHaveBeenCalled();
  });
});
