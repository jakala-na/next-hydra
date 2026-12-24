import { describe, expect, it } from "vitest";

import {
  cacheChange,
  changeTags,
  contentTags,
  latestTag,
  routeTag,
  settingsTag,
  sitemapTag,
} from "./cache-tags";

const overlaps = (
  read: string[] | undefined,
  change: ReturnType<typeof cacheChange>
) => read?.some((tag) => changeTags(change).includes(tag));
const article = { id: 4, kind: "article", slug: "guide" };
const edited = cacheChange("pages", article);

describe("Published dependency invalidation", () => {
  it("refreshes related and selected articles, including missing IDs, without evicting unrelated content", () => {
    const parent = contentTags(routeTag("/"), {
      blocks: [{ articles: [article, 5] }],
    });
    expect(overlaps(parent, edited)).toBeTruthy();
    expect(
      overlaps(parent, cacheChange("pages", { ...article, id: 5 }))
    ).toBeTruthy();
    expect(
      overlaps(contentTags("selection", [], [article.id]), edited)
    ).toBeTruthy();
    expect(overlaps(contentTags("selection", [], [7]), edited)).toBeFalsy();
    expect(
      overlaps(parent, cacheChange("media", { id: article.id }))
    ).toBeFalsy();
  });
  it("expires settings only when the shell changes", () => {
    expect(
      overlaps([settingsTag], cacheChange("site-settings", {}))
    ).toBeTruthy();
    expect(overlaps([settingsTag], edited)).toBeFalsy();
  });
  it("follows nested Lexical references, media and uploads including unresolved targets", () => {
    const media = cacheChange("media", { id: 8 });
    const page = contentTags(routeTag("/"), {
      body: [
        { fields: { doc: { relationTo: "pages", value: 4 } } },
        { relationTo: "media", value: { id: 8 } },
      ],
    });
    expect(overlaps(page, edited)).toBeTruthy();
    expect(overlaps(page, media)).toBeTruthy();
    expect(overlaps(contentTags("parent", { image: 8 }), media)).toBeTruthy();
    expect(
      overlaps(
        contentTags("parent", { relationTo: "media", value: null }),
        media
      )
    ).toBeTruthy();
    expect(overlaps(page, cacheChange("media", { id: 9 }))).toBeFalsy();
  });
  it("expires both route misses and article membership after a move and kind change", () => {
    const move = cacheChange(
      "pages",
      { ...article, kind: "landing", slug: "learn" },
      article
    );
    for (const tag of [
      routeTag("/guide"),
      routeTag("/learn"),
      latestTag,
      sitemapTag,
    ]) {
      expect(overlaps(contentTags(tag, null), move)).toBeTruthy();
    }
    expect(
      overlaps(
        [latestTag],
        cacheChange("pages", { ...article, kind: "landing" })
      )
    ).toBeFalsy();
    expect(overlaps([routeTag("/elsewhere")], move)).toBeFalsy();
  });
  it("avoids caching a partial dependency graph", () => {
    expect(
      contentTags(
        "parent",
        [],
        Array.from({ length: 150 }, (_, i) => i + 1)
      )
    ).toBeUndefined();
  });
});
