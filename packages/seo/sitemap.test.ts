import { routing } from "@repo/i18n/routing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pageAlternates } from "./alternates";
import { buildSitemap } from "./sitemap";

// oxlint-disable-next-line anti-slop/no-module-mocking, vitest/prefer-import-in-mock -- The site's own languages can be a single one, and their type lists only those.
vi.mock("@repo/i18n/config", () => ({
  defaultLocale: "en-US",
  locales: ["en-US", "it-IT"],
}));

const { defaultLocale } = routing;
const otherLocale = routing.locales.at(1);
if (!otherLocale) {
  throw new Error("The mocked site needs two languages.");
}

describe("Sitemap", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_WEB_URL", "https://www.example.com");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe(buildSitemap, () => {
    it("lists pages at their public URLs and links translations with their own paths", () => {
      const languages = Object.fromEntries([
        [defaultLocale, "https://www.example.com/about"],
        [otherLocale, `https://www.example.com/${otherLocale}/chi-siamo`],
        ["x-default", "https://www.example.com/about"],
      ]);
      expect(
        buildSitemap([
          { id: "about", locale: defaultLocale, path: "/about" },
          { id: "home", locale: defaultLocale, path: "/" },
          { id: "alias", locale: defaultLocale, path: "/homepage" },
          { id: "about", locale: otherLocale, path: "/chi-siamo" },
        ])
      ).toMatchObject([
        { url: "https://www.example.com/" },
        {
          alternates: { languages },
          url: "https://www.example.com/about",
        },
        { url: "https://www.example.com/homepage" },
        {
          alternates: { languages },
          url: `https://www.example.com/${otherLocale}/chi-siamo`,
        },
      ]);
    });
  });

  describe(pageAlternates, () => {
    it("makes a page shown in a fallback language canonical in that language", () => {
      const alternates = pageAlternates({
        contentLocale: defaultLocale,
        requested: { locale: otherLocale, path: "/about" },
        translations: [{ locale: defaultLocale, path: "/about" }],
      });
      expect(alternates?.canonical).toBe("https://www.example.com/about");
      expect(alternates?.languages).not.toHaveProperty(otherLocale);
    });
  });
});
