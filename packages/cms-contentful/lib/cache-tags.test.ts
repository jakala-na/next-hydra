import { describe, expect, it } from "vitest";

import { contentTags } from "./cache-tags";

describe("Contentful published cache dependencies", () => {
  it("includes nested entries, images, unresolved rich text links and references exactly once", () => {
    const sys = { id: "promo" };
    const data = {
      page: {
        componentsCollection: {
          items: [
            {
              sys,
              image: { __typename: "Asset", sys: { id: "cover" } },
              body: {
                json: {
                  data: { target: { sys: { id: "file", linkType: "Asset" } } },
                },
              },
            },
          ],
        },
        sys: { id: "home" },
      },
      references: [{ sys }, { sys: { id: "article" } }],
    };
    expect(new Set(contentTags("pages", data))).toEqual(
      new Set([
        "cms",
        "pages",
        "entry:home",
        "entry:promo",
        "asset:cover",
        "asset:file",
        "entry:article",
      ])
    );
  });

  it("keeps independent scopes on navigation and announcements, even when empty", () => {
    expect(
      contentTags("menu", { navigationCollection: { items: [] } })
    ).toEqual(["cms", "menu"]);
    expect(
      contentTags("announcement", { announcementCollection: { items: [] } })
    ).toEqual(["cms", "announcement"]);
  });

  it("never drops dependencies to fit the tag limit or caches missing pages", () => {
    const entries = Array.from({ length: 126 }, (_, i) => ({
      sys: { id: String(i) },
    }));
    expect(contentTags("pages", entries)).toHaveLength(128);
    for (const data of [
      undefined,
      [...entries, { sys: { id: "overflow" } }],
      { sys: { id: "bad,tag" } },
    ]) {
      expect(contentTags("pages", data)).toBeUndefined();
    }
  });
});
