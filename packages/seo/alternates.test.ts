import { routing } from "@repo/i18n/routing";
import { afterEach, describe, expect, it, vi } from "vitest";

import { languageUrls, pageAlternates, pageUrl } from "./alternates";

describe("site and multi-site page URLs", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("uses the installed site origin for ordinary CMS pages", () => {
    vi.stubEnv("NEXT_PUBLIC_WEB_URL", "https://editorial.example.test");
    expect(pageUrl({ locale: routing.defaultLocale, path: "/guides" })).toBe(
      "https://editorial.example.test/guides"
    );
  });

  it("keeps a registered brand origin and directory in canonical and language links", () => {
    const page = {
      locale: routing.defaultLocale,
      origin: "https://atlas.example.test",
      path: "/atlas/guides",
    };
    expect(
      pageAlternates({
        contentLocale: page.locale,
        requested: page,
        translations: [page],
      })
    ).toEqual({
      canonical: "https://atlas.example.test/atlas/guides",
      languages: {
        [page.locale]: "https://atlas.example.test/atlas/guides",
        "x-default": "https://atlas.example.test/atlas/guides",
      },
    });
  });
  it.each(routing.locales)("localizes brand paths once for %s", (locale) => {
    const segments = locale === routing.defaultLocale ? [] : [locale];
    const path = [...segments, "atlas", "guides"].join("/");
    expect(
      languageUrls([
        {
          locale,
          origin: "https://atlas.example.test",
          path: "/atlas/guides",
        },
      ])[locale]
    ).toBe(`https://atlas.example.test/${path}`);
  });
});
