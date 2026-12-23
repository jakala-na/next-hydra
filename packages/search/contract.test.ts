import { describe, expect, it } from "vitest";

import { decodeContentSearchHit, searchFacetLabels } from "./contract";

describe(searchFacetLabels, () => {
  it("reads stable values and translated labels independently of hits", () => {
    expect(
      searchFacetLabels([
        { banner: "Other rule metadata" },
        { facetLabels: { category: { "outdoor-packs": "Sacs de randonnée" } } },
        { facetLabels: { category: { bottles: "Gourdes" } } },
      ])
    ).toEqual({
      category: { bottles: "Gourdes", "outdoor-packs": "Sacs de randonnée" },
    });
  });

  it("ignores missing or malformed label metadata", () => {
    expect(searchFacetLabels(undefined)).toEqual({});
    expect(
      searchFacetLabels([{ facetLabels: { category: { broken: 12 } } }])
    ).toEqual({});
  });
});

describe(decodeContentSearchHit, () => {
  it.each([
    "/fr-FR/guide",
    "/guide/",
    "/a/../b",
    "/a?preview=true",
    "/a#b",
    "/a%2Fb",
  ])(
    "rejects a search path that cannot be used for an exact CMS lookup (%s)",
    (path) => {
      expect(() =>
        decodeContentSearchHit({
          contentCard: { id: "page", path, summary: "", title: "Guide" },
          objectID: "guide",
        })
      ).toThrow("Invalid page path");
    }
  );
});
