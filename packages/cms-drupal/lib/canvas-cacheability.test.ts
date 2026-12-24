import { describe, expect, it } from "vitest";

import { getCanvasCachePolicy } from "./canvas-cacheability";

const OVERLONG_CACHE_TAG_LENGTH = 257;
const OVERFLOWING_CACHE_TAG_COUNT = 129;

describe("Canvas cacheability", () => {
  it("preserves Drupal tags and caches permanent responses until invalidation", () => {
    expect(
      getCanvasCachePolicy({
        contexts: ["languages:language_content", "url"],
        maxAge: -1,
        tags: ["canvas_page:2", "node:42", "node:42"],
      })
    ).toStrictEqual({
      life: {
        expire: Number.POSITIVE_INFINITY,
        revalidate: Number.POSITIVE_INFINITY,
        stale: 300,
      },
      tags: ["canvas_page:2", "node:42"],
    });
  });

  it("honors finite Drupal max age values", () => {
    expect(
      getCanvasCachePolicy({
        contexts: [],
        maxAge: 120,
        tags: ["canvas_page:2"],
      })
    ).toStrictEqual({
      life: { expire: 120, revalidate: 120, stale: 120 },
      tags: ["canvas_page:2"],
    });
  });

  it("uses the list tag sent on node saves when a permanent page overflows", () => {
    expect(
      getCanvasCachePolicy({
        contexts: [],
        maxAge: -1,
        tags: Array.from(
          { length: OVERFLOWING_CACHE_TAG_COUNT },
          (_, index) => `node:${index}`
        ),
      })
    ).toStrictEqual({
      life: {
        expire: Number.POSITIVE_INFINITY,
        revalidate: Number.POSITIVE_INFINITY,
        stale: 300,
      },
      tags: ["node_list"],
    });
  });

  it("preserves template and custom dependencies when reducing entity tags", () => {
    const tags = [
      "config:canvas.content_template.node.article.full",
      "config:canvas.page_variant.site",
      "custom:header",
      "node_list",
      ...Array.from(
        { length: OVERFLOWING_CACHE_TAG_COUNT },
        (_, i) => `node:${i}`
      ),
      "canvas_page:1",
      "canvas_page:2",
    ];
    expect(
      getCanvasCachePolicy({ contexts: [], maxAge: 120, tags })
    ).toStrictEqual({
      life: { expire: 120, revalidate: 120, stale: 120 },
      tags: [...tags.slice(0, 4), "canvas_page:1", "canvas_page:2"],
    });
  });

  it("reduces media-heavy pages without losing template or file dependencies", () => {
    const tags = [
      "file:1",
      "config:canvas.page_variant.site",
      "node:20",
      ...Array.from(
        { length: OVERFLOWING_CACHE_TAG_COUNT },
        (_, i) => `media:${i}`
      ),
    ];
    expect(
      getCanvasCachePolicy({ contexts: [], maxAge: -1, tags })?.tags
    ).toStrictEqual([
      "file:1",
      "config:canvas.page_variant.site",
      "node:20",
      "media_list",
    ]);
  });

  it("keeps exact tags through the limit after deduplication", () => {
    const tags = Array.from(
      { length: OVERFLOWING_CACHE_TAG_COUNT - 1 },
      (_, i) => `node:${i}`
    );
    expect(
      getCanvasCachePolicy({
        contexts: [],
        maxAge: -1,
        tags: [...tags, "node:1"],
      })?.tags
    ).toStrictEqual(tags);
  });

  it("rejects malformed metadata at runtime", () => {
    const invalidTags = { contexts: [], maxAge: -1, tags: null };
    const invalidContexts = {
      contexts: [1],
      maxAge: -1,
      tags: ["canvas_page:2"],
    };
    // @ts-expect-error Drupal can return malformed tags despite the declared shape.
    expect(getCanvasCachePolicy(invalidTags)).toBeUndefined();
    // @ts-expect-error Drupal can return malformed contexts.
    expect(getCanvasCachePolicy(invalidContexts)).toBeUndefined();
  });

  it.each([
    {
      contexts: [],
      maxAge: -1,
      tags: Array.from(
        { length: OVERFLOWING_CACHE_TAG_COUNT },
        (_, i) => `custom:${i}`
      ),
    },
    {
      contexts: [],
      maxAge: 120,
      tags: ["x".repeat(OVERLONG_CACHE_TAG_LENGTH)],
    },
    { contexts: [], maxAge: -1, tags: ["node:2", "x".repeat(256)] },
    undefined,
    { contexts: [], maxAge: Number.NaN, tags: ["canvas_page:2"] },
    { contexts: [], maxAge: 0, tags: ["canvas_page:2"] },
    { contexts: [], maxAge: -2, tags: ["canvas_page:2"] },
    { contexts: [], maxAge: -1, tags: [] },
    { contexts: [], maxAge: -1, tags: [""] },
    { contexts: [], maxAge: -1, tags: ["node:2", "custom:section/42"] },
    { contexts: [], maxAge: -1, tags: ["node:2,media:1"] },
  ])("does not cache unsafe metadata %#", (cacheability) => {
    expect(getCanvasCachePolicy(cacheability)).toBeUndefined();
  });
});
