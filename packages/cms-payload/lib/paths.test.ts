import { defaultLocale, locales } from "@repo/i18n/config";
import { getPathname } from "@repo/i18n/navigation";
import { describe, expect, it } from "vitest";

import { isCmsRoute } from "../proxy";
import { contentPath, localizeLink } from "./paths";

describe("editorial content routes", () => {
  it.each(locales)(
    "localizes authored links once and preserves API/external targets: %s",
    (locale) => {
      const path = contentPath("resources", locale);
      expect(localizeLink("/resources?topic=service#guide", locale)).toBe(
        `${path}?topic=service#guide`
      );
      expect(localizeLink(path, locale)).toBe(path);
      expect(localizeLink("/api/cms/media", locale)).toBe("/api/cms/media");
      expect(localizeLink("https://example.test/guide", locale)).toBe(
        "https://example.test/guide"
      );
      expect(localizeLink("#guide", locale)).toBe("#guide");
    }
  );
  it.each(locales)(
    "resolves home and nested routes through installed routing: %s",
    (locale) => {
      expect(contentPath("home", locale)).toBe(
        getPathname({ href: "/", locale })
      );
      expect(contentPath("articles/maintenance", locale)).toBe(
        getPathname({ href: "/articles/maintenance", locale })
      );
    }
  );

  it.each([
    "//example.com",
    "https://example.com",
    "../cms",
    "%2Fcms",
    "home?redirect=evil",
    "Home",
    "cms/",
  ])("rejects an unsafe slug: %s", (slug) => {
    expect(() => contentPath(slug, defaultLocale)).toThrow(
      "Content slug must be a relative lowercase path"
    );
  });

  it("rejects unsupported locales", () => {
    expect(() => contentPath("home", "unknown")).toThrow(
      "Unsupported content locale"
    );
  });

  it.each(["cms", "cms/users", "api", "api/draft"])(
    "rejects reserved application paths: %s",
    (slug) => {
      expect(() => contentPath(slug, defaultLocale)).toThrow(
        "Content slug conflicts with an application route"
      );
    }
  );
});

describe("editorial identity route boundary", () => {
  it.each([
    "/cms",
    "/cms/login",
    "/api/cms",
    "/api/cms/users/login",
    "/api/draft",
    "/api/disable-draft",
  ])(
    "keeps editorial authentication independent of customer identity: %s",
    (path) => {
      expect(isCmsRoute(path)).toBeTruthy();
    }
  );

  it.each([
    "/cms-other",
    "/api/cms-other",
    "/api/draft-other",
    "/account",
    "/api/search",
    "/api/auth",
    "/api/revalidate",
  ])(
    "preserves the application's identity handling for other routes: %s",
    (path) => {
      expect(isCmsRoute(path)).toBeFalsy();
    }
  );
});
