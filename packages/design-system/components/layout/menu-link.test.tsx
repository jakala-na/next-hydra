import { describe, expect, it } from "vitest";

import { menuDestination } from "./menu-link";

describe("CMS menu links", () => {
  it("preserves localized destinations and prefetches only the chosen link", () => {
    const href = "/fr-FR/articles?topic=1#intro";
    expect(menuDestination(href)).toStrictEqual({ href, prefetch: false });
    expect(menuDestination(href, href)).toStrictEqual({ href, prefetch: true });
    expect(menuDestination("/other", href)).toStrictEqual({
      href: "/other",
      prefetch: false,
    });
  });

  it.each([
    "https://external.example",
    "//external.example",
    "#contact",
    "/api/data",
    "/files/info.pdf?dl=1",
  ])("leaves %s to the browser", (href) => {
    expect(menuDestination(href, href)).toBeUndefined();
  });
});
