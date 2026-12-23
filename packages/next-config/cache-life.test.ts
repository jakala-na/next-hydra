import { afterEach, describe, expect, it, vi } from "vitest";

import { publishedCacheLife } from "./cache-life";
import { cmsCacheKeys } from "./keys";

describe("published CMS cache policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([undefined, "", "timed"])("uses a short fallback for %s", (mode) => {
    vi.stubEnv("CMS_CACHE_MODE", mode);
    expect(publishedCacheLife(cmsCacheKeys().CMS_CACHE_MODE)).toEqual({
      expire: 86_400,
      revalidate: 900,
      stale: 300,
    });
  });

  it("keeps a bounded fallback even with webhook delivery", () => {
    expect(publishedCacheLife("webhook")).toEqual({
      expire: 604_800,
      revalidate: 86_400,
      stale: 300,
    });
  });

  it("rejects misspelled deployment settings", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("CMS_CACHE_MODE", "webhooks");
    expect(() => cmsCacheKeys()).toThrow("Invalid environment variables");
  });
});
