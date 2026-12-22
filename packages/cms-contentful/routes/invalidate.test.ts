// @vitest-environment node
import { signRequest } from "@contentful/node-apps-toolkit/requests";
import { lookupTag } from "@repo/cms-core/cache-dependencies";
import { afterEach, describe, expect, it, vi } from "vitest";

import { contentfulInvalidation, POST } from "./invalidate";

const env = {
  CONTENTFUL_DELIVERY_TOKEN: "delivery",
  CONTENTFUL_ENVIRONMENT: "stage",
  CONTENTFUL_SPACE_ID: "space",
  CONTENTFUL_WEBHOOK_SIGNING_SECRET: "s".repeat(64),
};
const path = "/api/cms/invalidate";
function incoming(
  topic: string,
  environment = "stage",
  secret = env.CONTENTFUL_WEBHOOK_SIGNING_SECRET,
  timestamp = Date.now(),
  body = JSON.stringify({
    sys: {
      environment: { sys: { id: environment } },
      id: "target",
      space: { sys: { id: "space" } },
    },
  })
) {
  const headers = { "x-contentful-topic": `ContentManagement.${topic}` };
  const signed = signRequest(
    secret,
    { body, headers, method: "POST", path },
    timestamp
  );
  return new Request(`https://store.example.com${path}`, {
    body,
    headers: { ...headers, ...signed },
    method: "POST",
  });
}
describe("direct Contentful invalidation", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("rejects requests when webhook credentials are missing", async () => {
    vi.stubEnv("CONTENTFUL_WEBHOOK_SIGNING_SECRET", undefined);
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
      post(incoming("Asset.publish", "stage", "w".repeat(64)))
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

  it("authenticates the original body, path, topic and timestamp before looking up parents", async () => {
    const expire = vi.fn<(tag: string) => void>();
    const post = contentfulInvalidation(env, expire);
    const lookup = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", lookup);
    const original = incoming("Entry.publish");
    const body = await original.text();
    const headers = Object.fromEntries(original.headers);
    const unsignedTopic = signRequest(env.CONTENTFUL_WEBHOOK_SIGNING_SECRET, {
      body,
      method: "POST",
      path,
    });
    const requests = [
      new Request(original.url, { body, method: "POST" }),
      new Request(original.url, { body: `${body} `, headers, method: "POST" }),
      new Request(`${original.url}/other`, { body, headers, method: "POST" }),
      new Request(original.url, {
        body,
        headers: {
          ...headers,
          "x-contentful-topic": "ContentManagement.Entry.delete",
        },
        method: "POST",
      }),
      new Request(original.url, {
        body,
        headers: { ...headers, ...unsignedTopic },
        method: "POST",
      }),
      new Request(original.url, {
        body,
        headers: {
          ...headers,
          "x-contentful-timestamp": String(Date.now() - 1000),
        },
        method: "POST",
      }),
      incoming("Entry.publish", "stage", undefined, Date.now() - 60_000),
      incoming("Entry.publish", "stage", undefined, Date.now() + 30_000),
    ];
    const responses = await Promise.all(requests.map(post));
    expect(responses.map((r) => r.status)).toEqual(requests.map(() => 401));
    expect(expire).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
  });

  it("suppresses simultaneous and completed replays and allows a failed delivery to retry", async () => {
    vi.useFakeTimers();
    const expire = vi.fn<(tag: string) => void>();
    const post = contentfulInvalidation(env, expire);
    const lookup = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(Response.json({ items: [], total: 0 }));
    vi.stubGlobal("fetch", lookup);
    const original = incoming("Entry.publish");
    const failed = await post(original.clone());
    const results = await Promise.all([
      post(original.clone()),
      post(original.clone()),
    ]);
    expect(results.map((r) => r.status)).toEqual(
      expect.arrayContaining([200, 401])
    );
    expire.mockClear();
    const duplicate = await contentfulInvalidation(
      env,
      expire
    )(original.clone());
    vi.advanceTimersByTime(60_000);
    const stale = await post(original);
    expect([failed.status, duplicate.status, stale.status]).toEqual([
      503, 401, 401,
    ]);
    expect(expire).not.toHaveBeenCalled();
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("expires localized path lookups and sitemap membership on article publication", async () => {
    const tags: string[] = [];
    const post = contentfulInvalidation(env, (tag) => {
      tags.push(tag);
    });
    const article = incoming(
      "Entry.publish",
      "stage",
      env.CONTENTFUL_WEBHOOK_SIGNING_SECRET,
      Date.now(),
      JSON.stringify({
        fields: { path: { "en-US": "/story", "fr-CA": "/histoire" } },
        sys: {
          contentType: { sys: { id: "article" } },
          environment: { sys: { id: "stage" } },
          id: "story",
          space: { sys: { id: "space" } },
        },
      })
    );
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
