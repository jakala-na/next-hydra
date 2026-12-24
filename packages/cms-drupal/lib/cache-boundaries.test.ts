import { routing } from "@repo/i18n/routing";
import { afterEach, assert, describe, expect, it, vi } from "vitest";

import { keys } from "../keys";
import { fetchLatestArticles } from "./latest-articles";

function configureDrupal() {
  vi.stubEnv("DRUPAL_BASE_URL", "https://cms.example");
  vi.stubEnv("DRUPAL_VIEWER_CLIENT_ID", "viewer");
  vi.stubEnv("DRUPAL_VIEWER_CLIENT_SECRET", "viewer-fixture");
  vi.stubEnv("DRUPAL_PREVIEWER_CLIENT_ID", "previewer");
  vi.stubEnv("DRUPAL_PREVIEWER_CLIENT_SECRET", "previewer-fixture");
}

describe("Drupal cache boundaries", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("uses anonymous persisted reads for published articles and authenticates previews", async () => {
    configureDrupal();
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ data: { nodeArticles: { nodes: [] } } })
      )
      .mockResolvedValueOnce(Response.json({ access_token: "previewer-token" }))
      .mockResolvedValueOnce(
        Response.json({ data: { nodeArticles: { nodes: [] } } })
      );
    vi.stubGlobal("fetch", request);
    await fetchLatestArticles(3, routing.defaultLocale);
    await fetchLatestArticles(3, routing.defaultLocale, true);
    expect(request.mock.calls.map(([, init]) => init?.method)).toEqual([
      "GET",
      "POST",
      "POST",
    ]);
    const [, oauth] = request.mock.calls;
    expect(oauth?.[0]).toBe("https://cms.example/oauth/token");
    const credentials = oauth?.[1]?.body;
    assert(credentials instanceof URLSearchParams);
    expect(credentials.get("client_id")).toBe("previewer");
    expect(credentials.get("client_secret")).toBe("previewer-fixture");
    const headers = request.mock.calls.map(([, init]) =>
      new Headers(init?.headers).get("authorization")
    );
    expect(headers).toStrictEqual([null, null, "Bearer previewer-token"]);
  });

  it("validates only named environment values and respects explicit empty origins", () => {
    configureDrupal();
    vi.stubEnv("CANVAS_EDITOR_ORIGINS", "");
    vi.stubEnv("CANVAS_SITE_URL", "");
    vi.stubEnv("DRUPAL_PUBLIC_FILES_URL", "https://cdn.example/assets/");
    vi.stubEnv("OTHER_SERVICE_TOKEN", "unrelated");
    const config = keys();
    expect(config).not.toHaveProperty("OTHER_SERVICE_TOKEN");
    expect(config.CANVAS_EDITOR_ORIGINS).toBe("");
    expect(config.CANVAS_SITE_URL).toBeUndefined();
    expect(config.DRUPAL_PUBLIC_FILES_URL).toBe("https://cdn.example/assets/");
    vi.stubEnv("DRUPAL_PUBLIC_FILES_URL", "https://*.example/");
    expect(() => keys()).toThrow("Invalid Drupal environment");
  });
});
