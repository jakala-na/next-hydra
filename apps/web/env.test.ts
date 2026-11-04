// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";

import { webServerEnvSchema } from "./env-schema";

describe("Web environment schema", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reads the configured homepage slug", () => {
    expect(
      webServerEnvSchema.parse({
        CMS_HOMEPAGE_SLUG: "homepage",
      }).CMS_HOMEPAGE_SLUG
    ).toBe("homepage");
  });

  it("preserves root CMS lookup by default", () => {
    expect(webServerEnvSchema.parse({}).CMS_HOMEPAGE_SLUG).toBe("/");
  });

  it("reads a shared revalidation secret", () => {
    expect(
      webServerEnvSchema.parse({
        REVALIDATION_SECRET: "a-secure-shared-revalidation-secret-value",
      }).REVALIDATION_SECRET
    ).toBe("a-secure-shared-revalidation-secret-value");
  });

  it("rejects a short revalidation secret", () => {
    expect(() =>
      webServerEnvSchema.parse({
        REVALIDATION_SECRET: "too-short",
      })
    ).toThrow(/REVALIDATION_SECRET/u);
  });
});
