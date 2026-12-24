import { describe, expect, it } from "vitest";

import { scopedLink } from "./scope";

describe("Scoped content links", () => {
  it("retains locale-first routing for public and preview mounts", () => {
    expect(scopedLink("/resources", { pathPrefix: "/atlas" })).toBe(
      "/atlas/resources"
    );
    expect(scopedLink("/fr-FR/resources", { pathPrefix: "/atlas" })).toBe(
      "/fr-FR/atlas/resources"
    );
    expect(scopedLink("/fr-FR", { pathPrefix: "/atlas" })).toBe("/fr-FR/atlas");
    expect(
      scopedLink("/fr-FR/resources", { pathPrefix: "/_brand-preview/1" })
    ).toBe("/fr-FR/_brand-preview/1/resources");
  });

  it("preserves ordinary and external links", () => {
    expect(scopedLink("/resources", { pathPrefix: "" })).toBe("/resources");
    expect(
      scopedLink("https://example.test/guide", { pathPrefix: "/atlas" })
    ).toBe("https://example.test/guide");
    expect(scopedLink("//example.test/guide", { pathPrefix: "/atlas" })).toBe(
      "//example.test/guide"
    );
    expect(scopedLink("#details", { pathPrefix: "/atlas" })).toBe("#details");
  });
});
