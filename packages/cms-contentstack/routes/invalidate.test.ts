// @vitest-environment node
import { constants, generateKeyPairSync, sign } from "node:crypto";

import { internalPaths } from "@repo/i18n/routing";
import { afterEach, describe, expect, it, vi } from "vitest";

import { contentstackInvalidation, POST } from "./invalidate";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
function cacheOperations() {
  return {
    revalidatePath: vi.fn<(path: string) => void>(),
    revalidateTag: vi.fn<(tag: string, profile: { expire: number }) => void>(),
  };
}

const env = {
  CONTENTSTACK_API_KEY: "stack",
  CONTENTSTACK_BRANCH: "model",
  CONTENTSTACK_DELIVERY_TOKEN: "delivery",
  CONTENTSTACK_ENVIRONMENT: "stage",
  CONTENTSTACK_SIGNING_PUBLIC_KEY: publicKey
    .export({ format: "pem", type: "spki" })
    .toString(),
};
const story = {
  content_type: { uid: "article" },
  entry: { locale: "en-us", uid: "child", url: "/story" },
};
function incoming(
  branch: string,
  environment: string,
  stack = "stack",
  payload: typeof story | { asset: { uid: string } } = story,
  event = "publish"
) {
  const body = JSON.stringify({
    api_key: stack,
    data: {
      branch: { uid: branch },
      ...payload,
      environment: { name: environment },
      status: "success",
    },
    event,
    module: "asset" in payload ? "asset" : "entry",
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
    const operations = cacheOperations();
    const unsigned = incoming("model", "stage");
    unsigned.headers.delete("x-contentstack-request-signature");
    const post = contentstackInvalidation(env, operations);
    const misconfigured = contentstackInvalidation(
      { ...env, CONTENTSTACK_SIGNING_PUBLIC_KEY: "invalid" },
      operations
    );
    await expect(post(unsigned)).resolves.toMatchObject({ status: 401 });
    await expect(
      misconfigured(incoming("model", "stage"))
    ).resolves.toMatchObject({ status: 401 });
    expect(operations.revalidateTag).not.toHaveBeenCalled();
    expect(operations.revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects changes to the signed request body before parent lookup", async () => {
    const operations = cacheOperations();
    const post = contentstackInvalidation(env, operations);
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
    expect(operations.revalidateTag).not.toHaveBeenCalled();
    expect(operations.revalidatePath).not.toHaveBeenCalled();
  });

  it("acknowledges unrelated branch or environment events without clearing the cache", async () => {
    const operations = cacheOperations();
    const post = contentstackInvalidation(env, operations);
    await expect(post(incoming("main", "stage"))).resolves.toMatchObject({
      status: 204,
    });
    await expect(post(incoming("model", "live"))).resolves.toMatchObject({
      status: 204,
    });
    await expect(
      post(incoming("model", "stage", "other"))
    ).resolves.toMatchObject({ status: 401 });
    expect(operations.revalidateTag).not.toHaveBeenCalled();
    expect(operations.revalidatePath).not.toHaveBeenCalled();
  });

  it("revalidates localized roots on unpublish", async () => {
    const operations = cacheOperations();
    const post = contentstackInvalidation(env, operations);
    const root = incoming(
      "model",
      "stage",
      "stack",
      {
        content_type: { uid: "landing_page" },
        entry: { locale: "fr-fr", uid: "home", url: "/" },
      },
      "unpublish"
    );
    await expect(post(root)).resolves.toMatchObject({ status: 200 });
    expect(operations.revalidatePath.mock.calls).toEqual(
      internalPaths("/").map((path) => [path])
    );
    expect(operations.revalidateTag).toHaveBeenCalledWith("entry:home", {
      expire: 0,
    });
  });

  it("expires shared assets without a path", async () => {
    const operations = cacheOperations();
    const post = contentstackInvalidation(env, operations);
    const asset = incoming(
      "model",
      "stage",
      "stack",
      { asset: { uid: "image" } },
      "unpublish"
    );
    await expect(post(asset)).resolves.toMatchObject({ status: 200 });
    expect(operations.revalidateTag).toHaveBeenCalledWith("asset:image", {
      expire: 0,
    });
    expect(operations.revalidatePath).not.toHaveBeenCalled();
  });

  it("groups the published paths for a polymorphic nested reference by owner type", async () => {
    const operations = cacheOperations();
    const post = contentstackInvalidation(env, operations);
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
    const tags = operations.revalidateTag.mock.calls.map(([tag]) => tag);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      cacheMode: "webhook",
      invalidated:
        new Set(tags).size + operations.revalidatePath.mock.calls.length,
    });
    expect(queries).toEqual([
      JSON.stringify({
        $or: [{ "target.uid": "child" }, { "blocks.hero.target.uid": "child" }],
      }),
    ]);
    expect(operations.revalidatePath.mock.calls).toEqual(
      internalPaths("/story").map((path) => [path])
    );
    expect(tags).toEqual(
      expect.arrayContaining(["entry:parent", "entry:child", "sitemap"])
    );
  });
});
