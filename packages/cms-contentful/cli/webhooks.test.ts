// @vitest-environment node
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { runWith } from "./test-environment";

const secret = "s".repeat(36);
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
  CMS_WEBHOOK_SECRET_STAGE: "z".repeat(36),
  CMS_WEBHOOK_SECRET_WEB: secret,
  CONTENTFUL_MANAGEMENT_TOKEN: token,
  CONTENTFUL_SPACE_ID: "space",
};
const directory = mkdtempSync(path.join(tmpdir(), "cms-hooks-"));
const file = path.join(directory, "targets.json");

describe("Contentful webhook command", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("provisions all destinations directly, stays read-only by default and handles masked headers", async () => {
    const run = runWith(env);
    const hooks: { name: string; sys: { id: string; version: number } }[] = [];
    const writes: string[] = [];
    const request = async (address: string, init: RequestInit) => {
      const url = new URL(address);
      expect(url.origin).toBe("https://api.contentful.com");
      expect(new Headers(init.headers).get("Authorization")).toBe(
        `Bearer ${token}`
      );
      if (url.pathname.includes("/environments/")) {
        return Response.json({ sys: { id: url.pathname.split("/").at(-1) } });
      }
      if (init.method === "GET") {
        return Response.json({ items: hooks, total: hooks.length });
      }
      writes.push(String(init.method));
      const body = await new Response(init.body).text();
      expect(body).not.toContain(token);
      const hook = z
        .object({ name: z.string() })
        .passthrough()
        .parse(
          JSON.parse(
            body
              .replaceAll(secret, "***")
              .replaceAll(env.CMS_WEBHOOK_SECRET_STAGE, "***")
          )
        );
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
      expect(hooks[0]).toMatchObject({
        active: true,
        headers: [
          { key: "x-cms-gateway", value: "cms.demo.web" },
          { key: "x-cms-webhook-secret", secret: true },
        ],
        topics: [
          "Entry.publish",
          "Entry.unpublish",
          "Entry.delete",
          "Asset.publish",
          "Asset.unpublish",
          "Asset.delete",
        ],
        url: `${web.origin}/api/cms/invalidate`,
      });
      expect(hooks[1]).toMatchObject({
        filters: [{ equals: [{ doc: "sys.environment.sys.id" }, "stage"] }],
      });
      await run(...args, "--apply");
      expect(writes).toEqual(["POST", "POST"]);
      await run(...args, "--apply", "--refresh");
      await run(...args, "--apply");
      expect(writes).toEqual(["POST", "POST", "PUT", "PUT"]);
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });
});
