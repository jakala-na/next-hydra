// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { invalidateWebhook } from "../cli/invalidate-webhook";
import { runWith } from "../cli/test-environment";
import { searchIndexWebhook } from "./webhook";

const secret = "s".repeat(64);
const run = runWith({
  CONTENTFUL_MANAGEMENT_TOKEN: "management",
  CONTENTFUL_SPACE_ID: "space",
  CONTENTFUL_WEBHOOK_SIGNING_SECRET: secret,
});
const both = [invalidateWebhook.id, searchIndexWebhook.id];
const productionIndex = `cms.store.production.${searchIndexWebhook.id}`;
const production = {
  environment: "master",
  id: "production",
  origin: "https://www.example.com",
  webhooks: both,
};
const staging = {
  environment: "staging",
  id: "staging",
  origin: "https://staging.example.com",
  webhooks: both,
};
const portal = {
  environment: "master",
  id: "portal",
  origin: "https://portal.example.com",
};

function fixture() {
  const directory = mkdtempSync(path.join(tmpdir(), "cms-search-"));
  const file = path.join(directory, "gateways.json");
  const args = ["webhooks", "--config", file];
  const configure = (webhooks: string[]) => {
    writeFileSync(
      file,
      JSON.stringify({
        gateways: [{ ...production, webhooks }, staging, portal],
        project: "store",
      })
    );
  };
  const hooks = new Map<string, unknown>();
  const reads: string[] = [];
  const writes: string[] = [];
  vi.stubGlobal("fetch", async (address: string, init: RequestInit) => {
    const url = new URL(address);
    if (init.method === "GET") {
      reads.push(url.pathname);
      if (url.pathname.endsWith("/signing_secret")) {
        return Response.json({
          redactedValue: secret.slice(-4),
          sys: {
            space: { sys: { id: "space" } },
            type: "WebhookSigningSecret",
          },
        });
      }
      if (url.pathname.includes("/environments/")) {
        return Response.json({ sys: { id: url.pathname.split("/").at(-1) } });
      }
      return Response.json({ items: [...hooks.values()], total: hooks.size });
    }
    writes.push(String(init.method));
    if (init.method === "POST") {
      const hook = z
        .object({ name: z.string() })
        .passthrough()
        .parse(JSON.parse(await new Response(init.body).text()));
      hooks.set(hook.name, { ...hook, sys: { id: hook.name, version: 7 } });
    } else if (init.method === "DELETE") {
      if (new Headers(init.headers).get("X-Contentful-Version") !== "7") {
        return new Response(null, { status: 409 });
      }
      hooks.delete(url.pathname.split("/").at(-1) ?? "");
    }
    return Response.json({});
  });
  const cleanup = () => {
    rmSync(directory, { force: true, recursive: true });
  };
  return { args, cleanup, configure, file, hooks, reads, writes };
}

describe("search webhook composition", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("plans and provisions two indexing frontends and one cache-only frontend in one run", async ({
    onTestFinished,
  }) => {
    const { args, cleanup, configure, hooks, reads, writes } = fixture();
    onTestFinished(cleanup);
    configure(both);
    await run(...args);
    expect(writes).toEqual([]);
    expect(reads).toEqual([
      "/spaces/space/webhook_definitions",
      "/spaces/space/environments/master",
      "/spaces/space/environments/staging",
      "/spaces/space/webhook_settings/signing_secret",
    ]);
    await run(...args, "--apply");
    expect(hooks.size).toBe(
      production.webhooks.length + staging.webhooks.length + 1
    );
    for (const row of [production, staging, portal]) {
      expect(hooks.get(`cms.store.${row.id}`)).toMatchObject({
        url: `${row.origin}${invalidateWebhook.path}`,
      });
    }
    for (const row of [production, staging]) {
      const name = `cms.store.${row.id}.${searchIndexWebhook.id}`;
      expect(hooks.get(name)).toMatchObject({
        active: true,
        filters: [
          { equals: [{ doc: "sys.environment.sys.id" }, row.environment] },
        ],
        headers: [{ key: "x-cms-gateway", value: name }],
        topics: searchIndexWebhook.topics,
        url: `${row.origin}${searchIndexWebhook.path}`,
      });
    }
  });

  it("keeps omitted hooks until pruning and removes only the deselected search destination", async ({
    onTestFinished,
  }) => {
    const { args, cleanup, configure, hooks, writes } = fixture();
    onTestFinished(cleanup);
    configure(both);
    await run(...args, "--apply");
    const retained = [...hooks.keys()].filter(
      (name) => name !== productionIndex
    );
    writes.length = 0;
    await run(...args, "--apply");
    configure([invalidateWebhook.id]);
    await run(...args, "--apply");
    await run(...args, "--prune");
    expect(writes).toEqual([]);
    await run(...args, "--apply", "--prune");
    expect(writes).toEqual(["DELETE"]);
    expect([...hooks.keys()]).toEqual(retained);
  });

  it("supports indexing alone and disabled destinations", async ({
    onTestFinished,
  }) => {
    const { args, cleanup, file, hooks } = fixture();
    onTestFinished(cleanup);
    writeFileSync(
      file,
      JSON.stringify({
        gateways: [
          { ...production, enabled: false, webhooks: [searchIndexWebhook.id] },
        ],
        project: "store",
      })
    );
    await run(...args, "--apply");
    expect([...hooks.keys()]).toEqual([productionIndex]);
    expect(hooks.get(productionIndex)).toMatchObject({
      active: false,
    });
  });
});
