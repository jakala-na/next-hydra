import { localization } from "@repo/site-config";
import { describe, expect, it } from "vitest";

import { isCmsPagePath } from "./routing";

describe(isCmsPagePath, () => {
  const locale = localization.defaultLocale;

  it.each([
    "/",
    "/home",
    "/guides/été",
    `/${locale}-guide`,
    `/guides/${locale}`,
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
    `/${locale}`,
    `/${locale.toLowerCase()}/guide`,
  ])("rejects paths that do not reach the requested page (%s)", (path) => {
    expect(isCmsPagePath(path)).toBeFalsy();
  });
});
