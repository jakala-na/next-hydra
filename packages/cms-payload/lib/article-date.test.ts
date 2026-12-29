import { describe, expect, it } from "vitest";

import { formatArticleDate, publicationDay } from "./article-date";

describe("Editorial publication dates", () => {
  it("shows the same UTC calendar day in the editor and on the card", () => {
    const instant = "2024-03-01T00:30:00+01:00";
    expect(publicationDay(instant)).toBe("2024-02-29");
    expect(formatArticleDate(instant, "en-US")).toBe("February 29, 2024");
    expect(publicationDay(null)).toBe("");
  });

  it("formats native timestamps for the reader's region", () => {
    expect(formatArticleDate("2026-09-28T00:00:00.000Z", "en-US")).toBe(
      "September 28, 2026"
    );
    expect(formatArticleDate("2026-09-28T00:00:00.000Z", "en-GB")).toBe(
      "28 September 2026"
    );
    expect(formatArticleDate("2026-09-28T00:00:00.000Z", "fr-FR")).toBe(
      "28 septembre 2026"
    );
  });

  it("keeps the editorial day at midnight and omits unusable dates", () => {
    expect(formatArticleDate("2026-09-28T00:00:00.000Z", "en-US")).toBe(
      "September 28, 2026"
    );
    expect(formatArticleDate(null, "en-US")).toBeUndefined();
    expect(formatArticleDate("invalid", "en-US")).toBeUndefined();
  });
});
