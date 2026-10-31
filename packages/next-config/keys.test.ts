import { afterEach, describe, expect, it, vi } from "vitest";

import { apiKeys, keys } from "./keys";

describe("application environment requirements", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("validates a standalone storefront without a separate API or Portless", () => {
    vi.stubEnv("PORTLESS_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_WEB_URL", "https://store.example");
    vi.stubEnv("NEXT_PUBLIC_API_URL", undefined);

    expect(keys().NEXT_PUBLIC_WEB_URL).toBe("https://store.example");
  });

  it("requires the separate API URL when its consumer is installed", () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => apiKeys()).toThrow("Invalid environment variables");

    vi.stubEnv("NEXT_PUBLIC_API_URL", "invalid");
    expect(() => apiKeys()).toThrow("Invalid environment variables");

    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example");
    expect(apiKeys().NEXT_PUBLIC_API_URL).toBe("https://api.example");
  });
});
