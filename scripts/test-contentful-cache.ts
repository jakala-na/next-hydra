// Run from the repository root, using a provisioned editorial space:
// node --use-system-ca --env-file=workspaces/cms-contentful/apps/web/.env.local scripts/test-contentful-cache.ts
import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { keys } from "../packages/cms-contentful/keys.ts";
import { cmsCacheKeys } from "../packages/next-config/keys.ts";
import { prepareWebApp } from "./production-web.ts";

async function publishedArticle(config: ReturnType<typeof keys>) {
  const {
    CONTENTFUL_SPACE_ID: space,
    CONTENTFUL_ENVIRONMENT: environment,
    CONTENTFUL_DELIVERY_TOKEN: token,
  } = config;
  const url = `https://graphql.contentful.com/content/v1/spaces/${encodeURIComponent(space)}/environments/${encodeURIComponent(environment)}`;
  const res = await fetch(url, {
    body: JSON.stringify({
      query:
        "query ArticlePath { articleCollection(limit:1) { items { sys { id } path } } }",
    }),
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    method: "POST",
    redirect: "error",
  });
  assert.equal(res.status, 200);
  const body: unknown = await res.json();
  assert.ok(
    body instanceof Object &&
      "data" in body &&
      body.data instanceof Object &&
      "articleCollection" in body.data
  );
  const list = body.data.articleCollection;
  assert.ok(
    list instanceof Object && "items" in list && Array.isArray(list.items)
  );
  const article: unknown = list.items[0];
  assert.ok(
    article instanceof Object &&
      "sys" in article &&
      article.sys instanceof Object &&
      "id" in article.sys &&
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Read the raw GraphQL response without coercing IDs.
      typeof article.sys.id === "string" &&
      "path" in article &&
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- The request helper checks the origin of this path.
      typeof article.path === "string",
    "Expected a published article"
  );
  return { id: article.sys.id, route: article.path };
}

await test(
  "Contentful production cache boundaries against live delivery and preview",
  { timeout: 180_000 },
  async (t) => {
    const { dir, start } = prepareWebApp(t, "cms-contentful");
    const secret = randomUUID();
    const signingSecret = randomBytes(32).toString("hex");
    const config = keys();
    const preview = config.CONTENTFUL_PREVIEW_SECRET;
    assert.ok(
      preview && config.CONTENTFUL_PREVIEW_TOKEN,
      "Load the workspace preview credentials"
    );
    const article = await publishedArticle(config);
    const log = path.join(dir, ".contentful-reads");
    writeFileSync(log, "");
    const origin = await start(
      {
        CONTENTFUL_WEBHOOK_SIGNING_SECRET: signingSecret,
        NEXT_PUBLIC_WEB_URL: "http://localhost:3000",
        NEXT_TELEMETRY_DISABLED: "1",
        NODE_ENV: "production",
        NODE_USE_SYSTEM_CA: "1",
        REVALIDATION_SECRET: secret,
      },
      new URL("contentful-reads.ts", import.meta.url).href
    );

    async function request(route: string, options: RequestInit = {}) {
      const url = new URL(route, origin);
      assert.equal(url.origin, origin);
      return await fetch(url, { ...options, redirect: "manual" });
    }
    async function expire(tag: string) {
      const res = await request("/api/revalidate", {
        body: JSON.stringify({ tags: [tag] }),
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
        },
        method: "POST",
      });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), {
        cacheMode: cmsCacheKeys().CMS_CACHE_MODE,
        paths: [],
        revalidated: true,
        tags: [tag],
      });
    }
    async function render(route: string, expected: string[], cookie = "") {
      writeFileSync(log, "");
      const res = await request(route, { headers: cookie ? { cookie } : {} });
      const body = await res.text();
      assert.equal(res.status, 200);
      assert.ok(
        !body.includes("NEXT_HTTP_ERROR_FALLBACK") &&
          !body.includes("data-dgst=")
      );
      if (route === "/sitemap.xml") {
        assert.ok(body.includes(article.route));
      } else {
        assert.ok(body.includes("<title>"));
      }
      if (cookie) {
        assert.ok(body.includes("noindex"));
      }
      // Allow background rendering to finish before invalidating the next tag.
      await wait(300);
      const calls = readFileSync(log, "utf-8")
        .trim()
        .split("\n")
        .filter(Boolean);
      assert.deepEqual(
        // oxlint-disable-next-line unicorn/no-array-sort -- Compare local arrays on the ES2022 target.
        calls.sort(),
        // oxlint-disable-next-line unicorn/no-array-sort -- The mapped list is fresh.
        expected.map((op) => `${op} 200`).sort(),
        `Upstream reads for ${route}`
      );
    }
    await expire("contentful");
    await render("/", ["Navigation", "Announcement", "Page"]);
    await render("/", []);
    await render(article.route, ["Page"]);
    await render(article.route, []);
    // A fresh space can require APQ registration on the first sitemap read.
    const warm = await request("/sitemap.xml");
    assert.equal(warm.status, 200);
    const xml = await warm.text();
    assert.ok(xml.includes(article.route));
    await render("/sitemap.xml", []);
    await expire("menu");
    await render("/", ["Navigation"]);
    await expire("announcement");
    await render("/", ["Announcement"]);
    await expire("contentful:sitemap");
    await render("/sitemap.xml", ["Sitemap"]);
    // Emulate Contentful's canonical request independently of the receiver SDK.
    const endpoint = "/api/cms/invalidate";
    const body = JSON.stringify({
      fields: { path: { "en-US": article.route } },
      sys: {
        contentType: { sys: { id: "article" } },
        environment: { sys: { id: config.CONTENTFUL_ENVIRONMENT } },
        id: article.id,
        space: { sys: { id: config.CONTENTFUL_SPACE_ID } },
      },
    });
    const signed = {
      "x-contentful-signed-headers":
        "x-contentful-signed-headers,x-contentful-timestamp,x-contentful-topic",
      "x-contentful-timestamp": String(Date.now()),
      "x-contentful-topic": "ContentManagement.Entry.publish",
    };
    const canonicalHeaders = Object.entries(signed)
      .map(([key, value]) => `${key}:${value}`)
      .join(";");
    const signature = createHmac("sha256", signingSecret)
      .update(["POST", endpoint, canonicalHeaders, body].join("\n"))
      .digest("hex");
    const publish = async () =>
      await request(endpoint, {
        body,
        headers: {
          ...signed,
          "content-type": "application/json",
          "x-contentful-signature": signature,
        },
        method: "POST",
      });
    const callback = await publish();
    assert.equal(callback.status, 200);
    const result: unknown = await callback.json();
    assert.ok(
      result instanceof Object &&
        "cacheMode" in result &&
        "invalidated" in result &&
        Number.isSafeInteger(result.invalidated)
    );
    assert.equal(result.cacheMode, cmsCacheKeys().CMS_CACHE_MODE);
    assert.ok(Number(result.invalidated) > 0);
    const replay = await publish();
    assert.equal(replay.status, 401);
    await render(article.route, ["Page"]);
    // The seeded homepage consumes the same article via Featured Articles.
    await render("/", ["Page"]);
    await render("/", []);
    const params = new URLSearchParams({
      id: article.id,
      locale: "en-US",
      secret: preview,
    });
    const draft = await request(`/api/draft?${params}`);
    assert.equal(draft.status, 307);
    assert.match(draft.headers.get("cache-control") ?? "", /no-store/u);
    const cookie = draft.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    assert.ok(cookie);
    await render(article.route, ["POST", "POST", "POST"], cookie);
    await render(article.route, ["POST", "POST", "POST"], cookie);
    const exit = await request("/api/disable-draft", { headers: { cookie } });
    assert.equal(exit.status, 307);
    assert.match(exit.headers.get("cache-control") ?? "", /no-store/u);
    await render(article.route, []);
  }
);
