import { localization } from "@repo/site-config";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resolvePreview } from "./preview";

const locale = localization.defaultLocale;
const target = { environment: "master", space: "space", token: "preview" };
const secret = "a".repeat(32);
const url = new URL(
  `https://example.test/api/draft?secret=${secret}&id=home&locale=${locale}`
);
async function preview(request = url) {
  return await resolvePreview(request, target, secret, locale);
}
function respond(path: string) {
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    expect(init.cache).toBe("no-store");
    expect(new Headers(init.headers).get("authorization")).toBe(
      "Bearer preview"
    );
    return Response.json({
      data: {
        entryCollection: { items: [{ __typename: "LandingPage", path }] },
      },
    });
  });
}
describe("Contentful draft entry", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(["secret", "locale", "id"])(
    "rejects missing %s without a CMS request",
    async (field) => {
      const request = new URL(url);
      request.searchParams.delete(field);
      vi.stubGlobal("fetch", () => {
        throw new Error("Unexpected lookup");
      });
      await expect(preview(request)).resolves.toBeUndefined();
    }
  );

  it.each([
    "//external.test",
    "/\\external.test",
    "/api/draft",
    `/${locale}/guide`,
    "/../..//external.test",
    "https://external.test/",
  ])("rejects an unsafe path %s", async (path) => {
    respond(path);
    await expect(preview()).resolves.toBeUndefined();
  });

  it.each(["/", "/home", "/guides/été"])(
    "uses the verified path %s without leaking query parameters",
    async (path) => {
      respond(path);
      const destination = await preview();
      expect(destination?.href).toBe(new URL(path, url.origin).href);
    }
  );
});
