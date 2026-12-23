import { afterEach, describe, expect, it, vi } from "vitest";

describe("shared Next.js configuration", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each([
    [undefined, "timed", 900],
    ["webhook", "webhook", 86_400],
  ] as const)(
    "builds the CMS profile and reported mode together for %s",
    async (value, mode, revalidate) => {
      vi.stubEnv("CMS_CACHE_MODE", value);
      const { baseConfig, config } = await import("./index");
      for (const options of [baseConfig, config]) {
        expect(options.cacheLife?.cms?.revalidate).toBe(revalidate);
        expect(options.env?.CMS_CACHE_MODE).toBe(mode);
      }
    }
  );

  it("allows the configured storefront hostname without its scheme or port", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_WEB_URL",
      "https://shopper-tunnel.ngrok-free.app:8443"
    );
    vi.stubEnv("PORTLESS_URL", undefined);
    vi.stubEnv("PORTLESS_NGROK_URL", undefined);

    const { config } = await import("./index");

    expect(config.allowedDevOrigins).toEqual(["shopper-tunnel.ngrok-free.app"]);
  });

  it("allows Portless's exact tunnel host alongside the local storefront", async () => {
    vi.stubEnv("NEXT_PUBLIC_WEB_URL", "https://web.storefront.localhost:1355");
    vi.stubEnv("PORTLESS_URL", "https://web.storefront.localhost:1355");
    vi.stubEnv("PORTLESS_NGROK_URL", "https://shopper-tunnel.ngrok-free.app");

    const { config } = await import("./index");

    expect(config.allowedDevOrigins).toEqual([
      "web.storefront.localhost",
      "shopper-tunnel.ngrok-free.app",
    ]);
  });

  it("does not turn invalid URLs or non-HTTP schemes into allowed hosts", async () => {
    vi.stubEnv("NEXT_PUBLIC_WEB_URL", undefined);
    vi.stubEnv("PORTLESS_URL", "not-a-url");
    vi.stubEnv("PORTLESS_NGROK_URL", "file:///tmp/tunnel");

    const { config } = await import("./index");

    expect(config.allowedDevOrigins).toEqual([]);
  });
});
