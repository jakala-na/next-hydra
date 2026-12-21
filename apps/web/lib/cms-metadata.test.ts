import { describe, expect, it } from "vitest";

import { cmsMetadata, cmsSitemap } from "./cms-metadata";

const origin = new URL("https://www.example.test");
describe("CMS metadata", () => {
  it("uses available translations and public homepage URLs", () => {
    const result = cmsMetadata(
      {
        locale: "fr-FR",
        metadata: { title: "Accueil" },
        translations: { "en-US": "/homepage", "fr-FR": "/accueil" },
      },
      "/homepage",
      "homepage",
      origin
    );
    expect(result.alternates).toEqual({
      canonical: "https://www.example.test/fr-FR",
      languages: {
        "en-US": "https://www.example.test/",
        "fr-FR": "https://www.example.test/fr-FR",
        "x-default": "https://www.example.test/",
      },
    });
  });

  it("uses the delivered locale on fallback and preserves metadata", () => {
    const page = cmsMetadata(
      { locale: "en-US", metadata: { title: "Resources" }, translations: {} },
      "resources",
      "homepage",
      origin
    );
    expect(page.title).toBe("Resources");
    expect(page.alternates?.canonical).toBe(
      "https://www.example.test/resources"
    );
  });

  it("deduplicates localized sitemap URLs and omits external and query links", () => {
    const pages = [
      "/homepage",
      "/",
      "/guides",
      "https://other.example",
      "//external",
      "/test?a=b",
    ].map((path) => ({ locale: "fr-FR" as const, path }));
    expect(
      cmsSitemap(pages, "homepage", origin).map((entry) => entry.url)
    ).toEqual([
      "https://www.example.test/fr-FR",
      "https://www.example.test/fr-FR/guides",
    ]);
  });
});
