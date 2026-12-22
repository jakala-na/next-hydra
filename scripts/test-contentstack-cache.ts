// Run from the source root after composing cms-contentstack. Requires OpenSSL.
// Both upstreams are local. Next, its proxy, the GraphQL client, the draft
// cookie, and the cache invalidation route all run in production mode.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { createServer } from "node:https";
import path from "node:path";
import { text } from "node:stream/consumers";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { cmsCacheKeys } from "../packages/next-config/keys.ts";
import { prepareWebApp } from "./production-web.ts";

const host = "127.0.0.1";
const secret = "local-test-only-contentstack-cache-secret";
const reads: string[] = [];

function counts(operations: string[]) {
  const totals = new Map<string, number>();
  for (const operation of operations) {
    totals.set(operation, (totals.get(operation) ?? 0) + 1);
  }
  return totals;
}

let revision = 1;

function fixture(
  operation: string,
  { locale, url }: { locale: string; url?: string },
  editor: string
) {
  reads.push(operation === "Sitemap" ? `sitemap:${locale}` : operation);
  const marker = [operation, locale, editor, revision].join("-");
  const system = { content_type_uid: "landing_page", locale, uid: "guide" };
  switch (operation) {
    case "PageQuery": {
      // Match the exact URL filter in the delivery API, including the slash.
      if (url !== "/" && url !== "/guide" && url !== "/other") {
        return { all_landing_page: { items: [] } };
      }
      const page = {
        components: [],
        display_title: `Body-${marker}`,
        seo_title: `Title-${marker}`,
        system,
        url,
      };
      return { all_landing_page: { items: [page] } };
    }
    case "getMenu": {
      const link = {
        children: [],
        external_url: null,
        internal_contentConnection: {
          edges: [{ node: { system: { uid: "linked-guide" }, url: "/guide" } }],
        },
        label: marker,
      };
      const menu = { main_navigation: { items: [link] } };
      return { all_navigation: { items: [menu] } };
    }
    case "SiteAnnouncement": {
      const notice = {
        enabled: true,
        link_label: "Read",
        link_url: "/guide",
        message: marker,
      };
      return { all_announcement: { items: [notice] } };
    }
    case "Sitemap": {
      const page = {
        system: { ...system, updated_at: "2026-01-01T00:00:00Z" },
        url: `/${marker}`,
      };
      return { all_landing_page: { items: [page], total: 1 } };
    }
    default: {
      throw new Error(`Unexpected operation ${operation}`);
    }
  }
}

async function graphql(req: IncomingMessage, preview: boolean) {
  const editor = req.headers.live_preview;
  assert.ok(!Array.isArray(editor));
  assert.equal(Boolean(editor), preview);
  assert.equal(req.headers.branch, "test-branch");
  assert.equal(req.headers.access_token, "csfixture");
  assert.equal(req.headers.preview_token, preview ? "cspreview" : undefined);

  const params = new URL(req.url ?? "/", "https://localhost").searchParams;
  const queryVariables: unknown = JSON.parse(params.get("variables") ?? "{}");
  const body: unknown =
    req.method === "GET"
      ? {
          operationName: params.get("operationName"),
          variables: queryVariables,
        }
      : JSON.parse(await text(req));
  assert.ok(
    body instanceof Object && "operationName" in body && "variables" in body
  );
  const { operationName, variables } = body;
  assert.ok(variables instanceof Object && "locale" in variables);
  const { locale } = variables;
  const url = "url" in variables ? variables.url : undefined;
  // This fixture accepts only the scalar GraphQL variables used by the app.
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Validate the fixture input at the HTTP boundary.
  assert.ok(typeof operationName === "string");
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Every operation requires a locale.
  assert.ok(typeof locale === "string");
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Only PageQuery supplies a URL.
  assert.ok(url === undefined || typeof url === "string");
  return fixture(operationName, { locale, url }, editor ?? "public");
}

async function upstream(
  t: TestContext,
  tls: { cert: Buffer; key: Buffer },
  preview: boolean
) {
  const server = createServer(tls, (req, res) => {
    graphql(req, preview)
      .then((data) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ data }));
      })
      // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Promise rejections can carry any value.
      .catch((error: unknown) => {
        res.writeHead(500).end();
        t.diagnostic(String(error));
      });
  });
  server.listen(0, host);
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  assert.ok(address instanceof Object);
  return `${host}:${address.port}`;
}

async function startApp(t: TestContext) {
  const { dir, start } = prepareWebApp(t, "cms-contentstack");
  const cert = path.join(dir, "cert.pem");
  const key = path.join(dir, "key.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-config",
      "/dev/stdin",
      "-keyout",
      key,
      "-out",
      cert,
    ],
    {
      input:
        "[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=localhost\n[ext]\nsubjectAltName=IP:127.0.0.1\n",
    }
  );
  const tls = { cert: readFileSync(cert), key: readFileSync(key) };
  const env = {
    ALGOLIA_APPLICATION_ID: "fixture",
    ALGOLIA_SEARCH_API_KEY: "fixture",
    CMS_HOMEPAGE_SLUG: "/",
    CONTENTSTACK_API_KEY: "fixture",
    CONTENTSTACK_BRANCH: "test-branch",
    CONTENTSTACK_DELIVERY_TOKEN: "csfixture",
    CONTENTSTACK_ENVIRONMENT: "test",
    CONTENTSTACK_GRAPHQL_HOST_NAME: await upstream(t, tls, false),
    CONTENTSTACK_LIVE_PREVIEW_HOST_NAME: await upstream(t, tls, true),
    CONTENTSTACK_PREVIEW_TOKEN: "cspreview",
    NEXT_PUBLIC_CONTENTSTACK_API_KEY: "fixture",
    NEXT_PUBLIC_CONTENTSTACK_ENVIRONMENT: "test",
    NEXT_PUBLIC_POSTHOG_HOST: "http://localhost:3000",
    NEXT_PUBLIC_POSTHOG_KEY: "phc_test",
    NEXT_PUBLIC_WEB_URL: "http://localhost:3000",
    NEXT_TELEMETRY_DISABLED: "1",
    NODE_ENV: "production",
    NODE_EXTRA_CA_CERTS: cert,
    REVALIDATION_SECRET: secret,
  };
  return await start(env);
}

// Requests must stay sequential. Each revision belongs to exactly one
// invalidation, and the next read can race the previous background render.
async function measureInvalidations(
  t: TestContext,
  expire: (tags: string) => Promise<void>,
  request: (route: string) => Promise<Response>
) {
  async function readPage() {
    const response = await request("/guide");
    assert.equal(response.status, 200);
    return await response.text();
  }
  const delays = [0, 1, 2, 5, 10, 20, 50, 100, 250, 500, 1000];
  let errors = 0;
  /* oxlint-disable no-await-in-loop -- Each measured interval starts after the previous response. */
  for (const delay of delays) {
    const trials = delay <= 100 ? 20 : 5;
    for (let trial = 0; trial < trials; trial += 1) {
      revision += 1;
      const start = performance.now();
      await expire("menu");
      const first = await readPage();
      const finished = performance.now();
      const menu = `getMenu-en-us-public-${revision}`;
      if (delay > 0) {
        await wait(delay);
      }
      revision += 1;
      const second = performance.now();
      await expire("announcement");
      const immediate = await readPage();
      await wait(75);
      const followup = await readPage();
      const notice = `SiteAnnouncement-en-us-public-${revision}`;
      const result = {
        delay,
        gapMs: second - finished,
        intervalMs: second - start,
        staleFollowup: !followup.includes(notice),
        staleMenu: !first.includes(menu),
        staleNotice: !immediate.includes(notice),
        trial,
      };
      t.diagnostic(JSON.stringify(result));
      if (result.staleMenu || result.staleNotice || result.staleFollowup) {
        errors += 1;
      }
    }
  }
  /* oxlint-enable no-await-in-loop */
  assert.equal(errors, 0, "Trials with stale route responses");
}

await test(
  "Contentstack production cache boundaries",
  { timeout: 180_000 },
  async (t) => {
    const origin = await startApp(t);
    const request = async (route: string, headers: HeadersInit = {}) => {
      const url = new URL(route, origin);
      assert.equal(url.origin, origin);
      return await fetch(url, { headers, redirect: "manual" });
    };
    async function expire(tags: string) {
      const res = await request(
        `/api/revalidate?secret=${secret}&tags=${tags}`
      );
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), {
        cacheMode: cmsCacheKeys().CMS_CACHE_MODE,
        paths: [],
        revalidated: true,
        tags: tags.split(","),
      });
    }
    async function read(
      route: string,
      expected: string[],
      headers?: HeadersInit
    ) {
      reads.length = 0;
      const res = await request(route, headers);
      assert.equal(res.status, 200, `${route} ${res.headers.get("location")}`);
      const body = await res.text();
      assert.deepEqual(
        counts(reads),
        counts(expected),
        `GraphQL reads for ${route}`
      );
      return body;
    }
    const all = ["PageQuery", "getMenu", "SiteAnnouncement"];
    const sitemap = ["sitemap:en-us"];
    const fullRender = [...all, ...sitemap];
    await expire("landing_page,menu,announcement");
    const first = await read("/guide", fullRender);
    assert.match(first, /<title>Title-PageQuery-en-us-public-1/u);
    assert.match(first, /Body-PageQuery-en-us-public-1/u);
    revision += 1;
    await read("/guide", []);
    await read("/other", ["PageQuery"]);
    // Page metadata has already populated the localized sitemap cache.
    await read("/sitemap.xml", []);

    const untrusted = await request(
      "/guide?live_preview=alice&redirected=true"
    );
    assert.equal(untrusted.status, 200);
    assert.match(await untrusted.text(), /Body-PageQuery-en-us-public-1/u);
    const redirect = await request("/guide?live_preview=alice");
    assert.equal(redirect.status, 307);
    const target = redirect.headers.get("location");
    assert.ok(target);
    const draft = await request(target);
    assert.equal(draft.status, 307);
    const [cookie] = (draft.headers.get("set-cookie") ?? "").split(";");
    assert.match(cookie, /^__prerender_bypass=/u);
    const preview = draft.headers.get("location");
    assert.ok(preview);
    assert.match(
      await read(preview, fullRender, { cookie }),
      /Body-PageQuery-en-us-alice-2/u
    );
    revision += 1;
    const updated = await read(preview, fullRender, { cookie });
    assert.match(updated, /Body-PageQuery-en-us-alice-3/u);
    assert.match(updated, /getMenu-en-us-alice-3/u);
    assert.match(updated, /SiteAnnouncement-en-us-alice-3/u);
    assert.match(
      await read(preview.replace("alice", "bob"), fullRender, { cookie }),
      /Body-PageQuery-en-us-bob-3/u
    );
    const clean = await read("/guide", fullRender, {
      cookie,
      "x-live-preview": "stale",
    });
    assert.doesNotMatch(clean, /-stale-/u);
    const published = await read("/guide", []);
    assert.match(published, /Body-PageQuery-en-us-public-1/u);
    assert.doesNotMatch(published, /-(?:alice|bob)-/u);

    if (process.argv.includes("--timing")) {
      await measureInvalidations(t, expire, request);
      return;
    }

    // Exercise one tag at a time against a warm route. The optional timing
    // run above deliberately overlaps invalidations with background renders.
    async function expectCachedGuide(marker: RegExp) {
      reads.length = 0;
      await t.waitFor(async () => {
        const response = await request("/guide");
        const html = await response.text();
        assert.equal(response.headers.get("x-nextjs-cache"), "HIT");
        assert.match(html, marker);
      });
      assert.deepEqual(reads, []);
    }
    await expectCachedGuide(/Body-PageQuery-en-us-public-1/u);
    await expire("menu");
    assert.match(await read("/guide", ["getMenu"]), /getMenu-en-us-public-3/u);
    await expectCachedGuide(/getMenu-en-us-public-3/u);
    revision += 1;
    await expire("announcement");
    const notice = await read("/guide", ["SiteAnnouncement"]);
    assert.match(notice, /SiteAnnouncement-en-us-public-4/u);
    assert.match(notice, /getMenu-en-us-public-3/u);
    assert.match(notice, /Body-PageQuery-en-us-public-1/u);
    await expectCachedGuide(/SiteAnnouncement-en-us-public-4/u);
    await read("/sitemap.xml", []);
    await expire("landing_page");
    assert.match(
      await read("/guide", ["PageQuery", ...sitemap]),
      /Body-PageQuery-en-us-public-4/u
    );
    assert.match(await read("/sitemap.xml", []), /Sitemap-en-us-public-4/u);
    await expectCachedGuide(/Body-PageQuery-en-us-public-4/u);
    revision += 1;
    await expire("contentstack:entry:linked-guide");
    const refreshed = await read("/guide", ["getMenu"]);
    assert.match(refreshed, /getMenu-en-us-public-5/u);
    assert.match(refreshed, /Body-PageQuery-en-us-public-4/u);
  }
);
