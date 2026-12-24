import { describe, expect, it } from "vitest";

import { contentTags } from "./cache-tags";

function connection(node: unknown) {
  return { edges: [{ node }] };
}
describe("Contentstack published reference dependencies", () => {
  it("captures nested projections through modular blocks, grouped links and images", () => {
    const image = { __typename: "SysAsset", system: { uid: "cover" } };
    const article = {
      imageConnection: connection(image),
      system: { uid: "article" },
    };
    const page = {
      components: [
        {
          HeroSection: {
            cta: [
              {
                internal_contentConnection: connection({
                  components: [
                    { group: { articlesConnection: connection(article) } },
                  ],
                  system: { uid: "landing" },
                }),
              },
            ],
            imageConnection: connection(image),
          },
        },
      ],
      system: { uid: "home" },
    };
    expect(new Set(contentTags("landing_page", page))).toEqual(
      new Set([
        "cms",
        "landing_page",
        "entry:home",
        "entry:landing",
        "entry:article",
        "asset:cover",
      ])
    );
  });

  it("keeps declared rich text targets even without resolved nodes", () => {
    const json = {
      children: [
        { attrs: { "entry-uid": "draft", type: "entry" }, type: "reference" },
        { attrs: { "asset-uid": "photo", type: "asset" }, type: "reference" },
      ],
    };
    expect(contentTags("article", { body: { json } })).toEqual(
      expect.arrayContaining(["entry:draft", "asset:photo"])
    );
  });

  it("tags a resolved owner even with no target nodes", () => {
    expect(
      contentTags("menu", {
        children: [{ internal_contentConnection: { edges: [] } }],
        system: { uid: "nav" },
      })
    ).toContain("entry:nav");
  });
});
