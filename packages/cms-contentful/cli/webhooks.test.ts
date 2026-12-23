// @vitest-environment node
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { runWith } from "./test-environment";
import { contentfulHooks } from "./webhooks";

const secret = "s".repeat(64);
const metadata = {
  redactedValue: secret.slice(-4),
  sys: { space: { sys: { id: "space" } }, type: "WebhookSigningSecret" },
};
const token = "management-fixture";
const web = {
  environment: "master",
  id: "web",
  origin: "https://store.example.com",
};
const stage = {
  environment: "stage",
  id: "stage",
  origin: "https://stage.example.com",
};
const env = {
  CONTENTFUL_MANAGEMENT_TOKEN: token,
  CONTENTFUL_SPACE_ID: "space",
  CONTENTFUL_WEBHOOK_SIGNING_SECRET: secret,
};
const directory = mkdtempSync(path.join(tmpdir(), "cms-hooks-"));
const file = path.join(directory, "targets.json");

describe("Contentful webhook command", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refuses mismatched keys, inaccessible settings and signing changes since planning", async () => {
    const unavailable = { ...metadata, redactedValue: "abcd" };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(Response.json(unavailable))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(unavailable));
    vi.stubGlobal("fetch", fetcher);
    const adapter = contentfulHooks("space", token, secret);
    await expect(adapter.signing()).rejects.toThrow("403");
    await expect(adapter.signing()).rejects.toThrow("does not match");
    const plan = await adapter.signing();
    expect(plan.action).toBe("create");
    await expect(plan.write?.()).rejects.toThrow("does not match");
    expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual([
      "GET",
      "GET",
      "GET",
      "GET",
    ]);
  });

  it("plans read-only, creates signing once before destinations and keeps it on refresh", async () => {
    const signed: { body: unknown; condition: string | null }[] = [];
    const run = runWith(env);
    const hooks: { name: string; sys: { id: string; version: number } }[] = [];
    const writes: string[] = [];
    const request = async (address: string, init: RequestInit) => {
      const url = new URL(address);
      expect(url.origin).toBe("https://api.contentful.com");
      expect(new Headers(init.headers).get("Authorization")).toBe(
        `Bearer ${token}`
      );
      if (url.pathname === "/spaces/space/webhook_settings/signing_secret") {
        if (init.method === "PUT") {
          signed.push({
            body: JSON.parse(await new Response(init.body).text()),
            condition: new Headers(init.headers).get("If-None-Match"),
          });
          writes.push("sign");
        }
        return signed.length
          ? Response.json(metadata)
          : new Response(null, { status: 404 });
      }
      if (url.pathname.includes("/environments/")) {
        return Response.json({ sys: { id: url.pathname.split("/").at(-1) } });
      }
      if (init.method === "GET") {
        return Response.json({ items: hooks, total: hooks.length });
      }
      writes.push(String(init.method));
      const body = await new Response(init.body).text();
      expect(body).not.toContain(token);
      expect(body).not.toContain(secret);
      const hook = z
        .object({ name: z.string() })
        .passthrough()
        .parse(JSON.parse(body));
      if (init.method === "POST") {
        hooks.push({
          ...hook,
          sys: { id: `hook-${hooks.length}`, version: 1 },
        });
      } else {
        const index = hooks.findIndex(
          (h) =>
            url.pathname === `/spaces/space/webhook_definitions/${h.sys.id}`
        );
        const current = hooks[index];
        if (init.method !== "PUT" || !current || current.name !== hook.name) {
          return new Response(null, { status: 404 });
        }
        const version = new Headers(init.headers).get("X-Contentful-Version");
        if (version !== String(current.sys.version)) {
          return new Response(null, { status: 409 });
        }
        hooks[index] = {
          ...hook,
          sys: { id: current.sys.id, version: current.sys.version + 1 },
        };
      }
      return Response.json({});
    };
    vi.stubGlobal("fetch", request);
    const args = ["webhooks", "--config", file];
    try {
      writeFileSync(
        file,
        JSON.stringify({ gateways: [web, stage], project: "demo" })
      );
      await run(...args);
      expect(writes).toEqual([]);
      await run(...args, "--apply");
      expect(signed).toEqual([{ body: { value: secret }, condition: "*" }]);
      expect(hooks).toMatchObject([
        {
          active: true,
          headers: [{ key: "x-cms-gateway", value: "cms.demo.web" }],
          topics: [
            "Entry.publish",
            "Entry.unpublish",
            "Entry.delete",
            "Asset.publish",
            "Asset.unpublish",
            "Asset.delete",
          ],
          url: `${web.origin}/api/cms/invalidate`,
        },
        {
          filters: [{ equals: [{ doc: "sys.environment.sys.id" }, "stage"] }],
        },
      ]);
      await run(...args, "--apply");
      expect(writes).toEqual(["sign", "POST", "POST"]);
      await run(...args, "--apply", "--refresh");
      await run(...args, "--apply");
      expect(writes).toEqual(["sign", "POST", "POST", "PUT", "PUT"]);
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });
});
