import { locales } from "@repo/i18n/config";
import { describe, expect, it } from "vitest";

import { scopedLink } from "./scope";

describe("Scoped content links", () => {
  it.each(locales)(
    "retains locale-first routing for public and preview mounts: %s",
    (locale) => {
      expect(scopedLink("/resources", { pathPrefix: "/atlas" })).toBe(
        "/atlas/resources"
      );
      expect(scopedLink(`/${locale}/resources`, { pathPrefix: "/atlas" })).toBe(
        `/${locale}/atlas/resources`
      );
      expect(scopedLink(`/${locale}`, { pathPrefix: "/atlas" })).toBe(
        `/${locale}/atlas`
      );
      expect(
        scopedLink(`/${locale}/resources`, { pathPrefix: "/_brand-preview/1" })
      ).toBe(`/${locale}/_brand-preview/1/resources`);
    }
  );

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
