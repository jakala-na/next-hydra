import { describe, expect, it } from "vitest";

import { isCmsPagePath } from "./routing";

describe(isCmsPagePath, () => {
  it.each([
    "/",
    "/home",
    "/guides/été",
    "/fr-FR-guide",
    "/guides/fr-FR",
    "/zz-ZZ/guide",
  ])("accepts the public path %s", (path) => {
    expect(isCmsPagePath(path)).toBeTruthy();
  });

  it.each([
    "",
    "relative",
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
    "/api",
    "/api/draft",
    "/a\tb",
    "/a\nb",
    "/fr-FR",
    "/fr-fr/guide",
    "/en-US/guide",
  ])("rejects paths that do not reach the requested page (%s)", (path) => {
    expect(isCmsPagePath(path)).toBeFalsy();
  });
});
