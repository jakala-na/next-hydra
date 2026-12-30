import { defaultLocale } from "@repo/i18n/config";
import type { ContentIndexer } from "@repo/search/content-indexer";
import { describe, expect, it, vi } from "vitest";

import { toContentSearchDocument } from "../lib/content-search";
import { fingerprintWriter } from "./tracker";

describe("Search projection changes", () => {
  it("skips a repeated public representation and delivers an edited title", async () => {
    const writer = {
      delete: vi.fn<ContentIndexer["delete"]>(),
      upsert: vi.fn<ContentIndexer["upsert"]>(),
    };
    const record = toContentSearchDocument(
      {
        id: 7,
        kind: "article",
        slug: "example",
        title: "First",
        _status: "published",
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
      },
      defaultLocale
    );
    const hashes = new Map<string, string>();
    await fingerprintWriter(writer, new Map(), hashes).upsert([record]);
    const next = fingerprintWriter(writer, hashes, new Map());
    await next.upsert([record]);
    expect(writer.upsert).toHaveBeenCalledOnce();
    const changed = {
      ...record,
      contentCard: { ...record.contentCard, title: "Second" },
    };
    await next.upsert([changed]);
    expect(writer.upsert).toHaveBeenLastCalledWith([changed]);
    await next.delete([record.objectID]);
    expect(writer.delete).toHaveBeenCalledWith([record.objectID]);
  });
});
