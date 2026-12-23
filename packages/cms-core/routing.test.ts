import { describe, expect, it } from "vitest";

import { publicCmsPagePath, resolveCmsPagePath } from "./routing";

describe(publicCmsPagePath, () => {
  it.each(["home", "/home", "//home//"])(
    "reserves the public root for the configured homepage %s",
    (slug) => {
      expect(publicCmsPagePath("/home", slug)).toBe("/");
      expect(publicCmsPagePath("/", slug)).toBeUndefined();
    }
  );

  it("preserves the default homepage and nested localized paths", () => {
    expect(publicCmsPagePath("/", "/")).toBe("/");
    expect(publicCmsPagePath("/guides/été", "home")).toBe("/guides/été");
  });

  it.each([
    "//host",
    "/about/",
    "/about ",
    "/a//b",
    "/a/./b",
    "/a/../b",
    "/a%2Fb",
    "/a?b",
    "/a#b",
    "/a\\b",
    "/api/draft",
  ])("rejects paths that do not reach the requested page (%s)", (path) => {
    expect(publicCmsPagePath(path, "/")).toBeUndefined();
  });
});

describe(resolveCmsPagePath, () => {
  it.each(["homepage", "/homepage", "//homepage//"])(
    "maps the root route to the configured CMS homepage slug %s",
    (homepageSlug) => {
      expect(resolveCmsPagePath(undefined, homepageSlug)).toBe("/homepage");
    }
  );

  it("preserves the root path when no custom homepage is configured", () => {
    expect(resolveCmsPagePath(undefined, "/")).toBe("/");
  });

  it("uses the requested CMS path for non-root routes", () => {
    expect(resolveCmsPagePath(["about", "team"], "homepage")).toBe(
      "/about/team"
    );
  });

  it.each(["about/team", "/about/team", "/about/team/"])(
    "normalizes the scalar runtime path %s",
    (path) => {
      expect(resolveCmsPagePath(path, "homepage")).toBe("/about/team");
    }
  );

  it("maps Next.js dynamic route placeholders to the configured homepage", () => {
    expect(resolveCmsPagePath("%%drp:url:f08091a98bfdc8%%", "homepage")).toBe(
      "/homepage"
    );
  });
});
