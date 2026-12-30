import { describe, expect, it } from "vitest";

import { createContentSearchProjection } from "./search/runtime";

describe("Payload Search projection", () => {
  it("isolates regional locales and uses the shared Resource card", () => {
    const projection = createContentSearchProjection("demo--content");
    expect(projection.indexName({ locale: "fr-FR" })).toBe("demo--content");
    expect(projection.filters({ locale: "fr-FR" })).toEqual([
      { attribute: "locales", values: ["fr-FR"] },
    ]);
    const record = {
      contentCard: {
        contentType: "article",
        id: "1",
        path: "/articles/maintenance",
        summary: "Guide",
        title: "Maintenance",
      },
      objectID: "article:1:fr-FR",
    };
    expect(
      projection.toContentSearchHit(record, { locale: "fr-FR" })
    ).toMatchObject({ contentCard: { path: "/articles/maintenance" } });
    expect(projection.searchableAttributes(["fr-FR"])).toContainEqual(
      expect.objectContaining({ attribute: "searchText" })
    );
    expect(projection.attributesToRetrieve).not.toContain("searchText");
  });

  it("rejects unsafe Resource destinations", () => {
    const projection = createContentSearchProjection("content");
    const record = {
      contentCard: {
        id: "1",
        path: "//external.test",
        summary: "",
        title: "Guide",
      },
      objectID: "1",
    };
    expect(() =>
      projection.toContentSearchHit(record, { locale: "en-US" })
    ).toThrow(/Invalid page path/u);
  });
});
