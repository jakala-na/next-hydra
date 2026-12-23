import { describe, expect, it } from "vitest";

import { isCmsPagePath } from "./routing";

describe(isCmsPagePath, () => {
  it.each(["/", "/home", "/guides/été"])(
    "accepts the public path %s",
    (path) => {
      expect(isCmsPagePath(path)).toBeTruthy();
    }
  );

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
    "/api/draft",
  ])("rejects paths that do not reach the requested page (%s)", (path) => {
    expect(isCmsPagePath(path)).toBeFalsy();
  });
});
