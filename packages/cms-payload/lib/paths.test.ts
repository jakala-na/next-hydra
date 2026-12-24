import { describe, expect, it } from "vitest";

import { isCmsRoute } from "../proxy";
import { contentPath } from "./paths";

describe("editorial content routes", () => {
  it("resolves the home and nested routes with regional prefixes", () => {
    expect(contentPath("home", "en-US")).toBe("/");
    expect(contentPath("home", "fr-FR")).toBe("/fr-FR");
    expect(contentPath("articles/maintenance", "en-US")).toBe(
      "/articles/maintenance"
    );
    expect(contentPath("articles/maintenance", "fr-FR")).toBe(
      "/fr-FR/articles/maintenance"
    );
  });

  it.each([
    "//example.com",
    "https://example.com",
    "../cms",
    "%2Fcms",
    "home?redirect=evil",
    "Home",
    "cms/",
  ])("rejects an unsafe slug: %s", (slug) => {
    expect(() => contentPath(slug, "en-US")).toThrow(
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
      expect(() => contentPath(slug, "en-US")).toThrow(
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
