// @vitest-environment node
import { constants, generateKeyPairSync, sign } from "node:crypto";

import { lookupTag } from "@repo/cms-core/cache-dependencies";
import { afterEach, describe, expect, it, vi } from "vitest";

import { contentstackInvalidation, POST } from "./invalidate";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const env = {
  CONTENTSTACK_API_KEY: "stack",
  CONTENTSTACK_BRANCH: "model",
  CONTENTSTACK_DELIVERY_TOKEN: "delivery",
  CONTENTSTACK_ENVIRONMENT: "stage",
  CONTENTSTACK_SIGNING_PUBLIC_KEY: publicKey
    .export({ format: "pem", type: "spki" })
    .toString(),
};
function incoming(branch: string, environment: string, stack = "stack") {
  const body = JSON.stringify({
    api_key: stack,
    data: {
      branch: { uid: branch },
      content_type: { uid: "article" },
      entry: { locale: "en-us", uid: "child", url: "/story" },
      environment: { name: environment },
      status: "success",
    },
    event: "publish",
    module: "entry",
  });
  const signature = sign("sha256", Buffer.from(body), {
    key: privateKey,
    padding: constants.RSA_PKCS1_PSS_PADDING,
    saltLength: 32,
  });
  return new Request("https://example.com/api/cms/invalidate", {
    body,
    headers: {
      "x-contentstack-request-signature": `v1=${signature.toString("base64")}`,
    },
    method: "POST",
  });
}
describe("direct Contentstack invalidation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("rejects requests when webhook credentials are missing", async () => {
    vi.stubEnv("CONTENTSTACK_SIGNING_PUBLIC_KEY", undefined);
    await expect(POST(incoming("model", "stage"))).resolves.toMatchObject({
      status: 401,
    });
  });

  it("rejects unsigned deliveries and malformed signing keys before expiring tags", async () => {
    const expire = vi.fn<(tag: string) => void>();
    const unsigned = incoming("model", "stage");
    unsigned.headers.delete("x-contentstack-request-signature");
    const post = contentstackInvalidation(env, expire);
    const misconfigured = contentstackInvalidation(
      { ...env, CONTENTSTACK_SIGNING_PUBLIC_KEY: "invalid" },
      expire
    );
    await expect(post(unsigned)).resolves.toMatchObject({ status: 401 });
    await expect(
      misconfigured(incoming("model", "stage"))
    ).resolves.toMatchObject({ status: 401 });
    expect(expire).not.toHaveBeenCalled();
  });

  it("rejects changes to the signed request body before parent lookup", async () => {
    const expire = vi.fn<(tag: string) => void>();
    const post = contentstackInvalidation(env, expire);
    const original = incoming("model", "stage");
    const body = await original.text();
    const altered = new Request(original.url, {
      body: body.replace("child", "other"),
      headers: original.headers,
      method: "POST",
    });
    const lookup = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", lookup);
    await expect(post(altered)).resolves.toMatchObject({ status: 401 });
    expect(lookup).not.toHaveBeenCalled();
    expect(expire).not.toHaveBeenCalled();
  });

  it("acknowledges unrelated branch or environment events without clearing the cache", async () => {
    const expire = vi.fn<(tag: string) => void>();
    const post = contentstackInvalidation(env, expire);
    await expect(post(incoming("main", "stage"))).resolves.toMatchObject({
      status: 204,
    });
    await expect(post(incoming("model", "live"))).resolves.toMatchObject({
      status: 204,
    });
    await expect(
      post(incoming("model", "stage", "other"))
    ).resolves.toMatchObject({ status: 401 });
    expect(expire).not.toHaveBeenCalled();
  });

  it("groups the published paths for a polymorphic nested reference by owner type", async () => {
    const expired: string[] = [];
    const post = contentstackInvalidation(env, (tag) => {
      expired.push(tag);
    });
    const link = {
      data_type: "reference",
      reference_to: ["article", "page"],
      uid: "target",
    };
    const queries: string[] = [];
    vi.stubGlobal("fetch", (url: URL) => {
      const query = url.searchParams.get("query");
      if (query) {
        queries.push(query);
        return Response.json({ count: 1, entries: [{ uid: "parent" }] });
      }
      return Response.json({
        content_types: [
          {
            schema: [
              link,
              { blocks: [{ schema: [link], uid: "hero" }], uid: "blocks" },
            ],
            uid: "page",
          },
        ],
        count: 1,
      });
    });
    vi.stubEnv("CMS_CACHE_MODE", "webhook");
    const response = await post(incoming("model", "stage"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      cacheMode: "webhook",
      invalidated: new Set(expired).size,
    });
    expect(queries).toEqual([
      JSON.stringify({
        $or: [{ "target.uid": "child" }, { "blocks.hero.target.uid": "child" }],
      }),
    ]);
    expect(expired).toEqual(
      expect.arrayContaining([
        "contentstack:entry:parent",
        "contentstack:entry:child",
        "contentstack:sitemap",
        lookupTag("contentstack", "/story"),
      ])
    );
  });
});
