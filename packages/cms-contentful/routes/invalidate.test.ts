// @vitest-environment node
import { lookupTag } from "@repo/cms-core/cache-dependencies";
import { afterEach, describe, expect, it, vi } from "vitest";

import { contentfulInvalidation, POST } from "./invalidate";

const env = {
  CMS_WEBHOOK_SECRET: "s".repeat(40),
  CONTENTFUL_DELIVERY_TOKEN: "delivery",
  CONTENTFUL_ENVIRONMENT: "stage",
  CONTENTFUL_SPACE_ID: "space",
};
function incoming(
  topic: string,
  environment = "stage",
  secret = env.CMS_WEBHOOK_SECRET
) {
  return new Request("https://store.example.com/api/cms/invalidate", {
    body: JSON.stringify({
      sys: {
        environment: { sys: { id: environment } },
        id: "target",
        space: { sys: { id: "space" } },
      },
    }),
    headers: {
      "x-cms-webhook-secret": secret,
      "x-contentful-topic": `ContentManagement.${topic}`,
    },
    method: "POST",
  });
}
describe("direct Contentful invalidation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("rejects requests when webhook credentials are missing", async () => {
    vi.stubEnv("CMS_WEBHOOK_SECRET", undefined);
    await expect(POST(incoming("Asset.publish"))).resolves.toMatchObject({
      status: 401,
    });
  });

  it("rejects wrong credentials, mismatched environments and unrelated events", async () => {
    const expire = vi.fn<(tag: string) => void>();
    const post = contentfulInvalidation(env, expire);
    const fetchPage = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchPage);
    await expect(
      post(incoming("Asset.publish", "stage", "incorrect"))
    ).resolves.toMatchObject({ status: 401 });
    await expect(
      post(incoming("Asset.publish", "master"))
    ).resolves.toMatchObject({ status: 403 });
    await expect(post(incoming("Entry.save"))).resolves.toMatchObject({
      status: 403,
    });
    expect(expire).not.toHaveBeenCalled();
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("expires localized path lookups and sitemap membership on article publication", async () => {
    const tags: string[] = [];
    const post = contentfulInvalidation(env, (tag) => {
      tags.push(tag);
    });
    const request = incoming("Entry.publish");
    const article = new Request(request.url, {
      body: JSON.stringify({
        fields: { path: { "en-US": "/story", "fr-CA": "/histoire" } },
        sys: {
          contentType: { sys: { id: "article" } },
          environment: { sys: { id: "stage" } },
          id: "story",
          space: { sys: { id: "space" } },
        },
      }),
      headers: request.headers,
      method: "POST",
    });
    vi.stubGlobal("fetch", (url: URL) => {
      expect(url.searchParams.get("links_to_entry")).toBe("story");
      return Response.json({ items: [{ sys: { id: "section" } }], total: 1 });
    });
    await expect(post(article)).resolves.toMatchObject({ status: 200 });
    expect(tags).toEqual(
      expect.arrayContaining([
        "contentful:entry:section",
        "contentful:entry:story",
        "contentful:sitemap",
        lookupTag("contentful", "/story"),
        lookupTag("contentful", "/histoire"),
      ])
    );
  });

  it("resolves a published asset's direct owners across pages", async () => {
    const tags: string[] = [];
    const post = contentfulInvalidation(env, (tag) => {
      tags.push(tag);
    });
    vi.stubGlobal("fetch", (url: URL) => {
      expect(url.searchParams.get("links_to_asset")).toBe("target");
      expect(url.pathname).toBe("/spaces/space/environments/stage/entries");
      return Response.json({
        items: [{ sys: { id: `parent${url.searchParams.get("skip")}` } }],
        total: 2,
      });
    });
    vi.stubEnv("CMS_CACHE_MODE", "timed");
    const response = await post(incoming("Asset.publish"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      cacheMode: "timed",
      invalidated: new Set(tags).size,
    });
    expect(tags).toEqual(
      expect.arrayContaining([
        "contentful:asset:target",
        "contentful:entry:parent0",
        "contentful:entry:parent1",
      ])
    );
    expect(tags).not.toContain("contentful");
    expect(tags).not.toContain("contentful:sitemap");
  });

  it("expires a removed target without resolving a missing entry and requests retry on failed lookups", async () => {
    const expire = vi.fn<(tag: string) => void>();
    const post = contentfulInvalidation(env, expire);
    const fetchPage = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 429 }));
    vi.stubGlobal("fetch", fetchPage);
    await expect(post(incoming("Entry.unpublish"))).resolves.toMatchObject({
      status: 200,
    });
    expect(expire).toHaveBeenCalledWith("contentful:entry:target");
    expect(expire).toHaveBeenCalledWith("contentful:sitemap");
    expect(fetchPage).not.toHaveBeenCalled();
    await expect(post(incoming("Entry.publish"))).resolves.toMatchObject({
      status: 503,
    });
  });
});
