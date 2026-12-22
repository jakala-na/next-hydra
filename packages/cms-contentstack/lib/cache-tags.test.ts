import { lookupTag } from "@repo/cms-core/cache-dependencies";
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
        "contentstack",
        "landing_page",
        "contentstack:entry:home",
        "contentstack:entry:landing",
        "contentstack:entry:article",
        "contentstack:asset:cover",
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
      expect.arrayContaining([
        "contentstack:entry:draft",
        "contentstack:asset:photo",
      ])
    );
  });

  it("tags a missing route and a resolved owner even with no target nodes", () => {
    expect(contentTags("landing_page", undefined, "/path")).toContain(
      lookupTag("contentstack", "/path")
    );
    expect(
      contentTags("menu", {
        children: [{ internal_contentConnection: { edges: [] } }],
        system: { uid: "nav" },
      })
    ).toContain("contentstack:entry:nav");
  });
});
