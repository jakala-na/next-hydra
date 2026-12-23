import { describe, expect, it } from "vitest";

import { resolveCmsPagePath } from "./cms-routing";

describe(resolveCmsPagePath, () => {
  it("resolves absent catch-all segments and draft fallback parameters to the root", () => {
    expect(resolveCmsPagePath(undefined)).toBe("/");
    expect(resolveCmsPagePath([])).toBe("/");
    expect(resolveCmsPagePath("%%drp:url:f08091a98bfdc8%%")).toBe("/");
  });

  it("passes decoded segments through with a leading slash", () => {
    expect(resolveCmsPagePath(["guides", "été"])).toBe("/guides/été");
    expect(resolveCmsPagePath(["homepage"])).toBe("/homepage");
  });

  it.each(["about/team", "/about/team", "/about/team/"])(
    "normalizes the scalar runtime path %s",
    (path) => {
      expect(resolveCmsPagePath(path)).toBe("/about/team");
    }
  );
});
