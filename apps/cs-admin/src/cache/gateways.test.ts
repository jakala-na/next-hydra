import { describe, expect, it } from "vitest";
import { z } from "zod";

import { stackClient, plan } from "./gateways";

const website = {
  branch: "main",
  enabled: true,
  environment: "prod",
  key: "www",
  origin: "https://site.example.com",
};
const shop = {
  ...website,
  enabled: false,
  key: "store",
  origin: "https://shop.example.com",
};
const payload = z.object({
  webhook: z.object({ name: z.string() }).passthrough(),
});

function stack() {
  const hooks = new Map<string, unknown>();
  const writes: string[] = [];
  const denied = new Set<string>();
  const client = stackClient("install", async (path, init) => {
    const url = new URL(path, "https://example.com");
    const uid = url.pathname.split("/").at(-1) ?? "";
    if (init.method === "GET") {
      if (uid === "branches") {
        return Response.json({
          branches: [{ uid: "main" }, { uid: "preview" }],
        });
      }
      if (uid === "environments") {
        return Response.json({
          environments: [
            { name: "Stage", uid: "stage" },
            { name: "Live", uid: "prod" },
          ],
        });
      }
      const offset = Number(url.searchParams.get("skip"));
      return Response.json({
        count: hooks.size,
        webhooks: [...hooks.values()].slice(offset, offset + 1),
      });
    }
    writes.push(`${init.method} ${url.pathname}`);
    if (denied.has(uid)) {
      return Response.json({}, { status: 403 });
    }
    if (init.method === "DELETE") {
      hooks.delete(uid);
    } else {
      const { webhook } = payload.parse(await new Response(init.body).json());
      const key = init.method === "POST" ? `id${hooks.size}` : uid;
      hooks.set(key, { ...webhook, uid: key });
    }
    return Response.json({});
  });
  return { client, denied, hooks, writes };
}
describe("Stack App destinations", () => {
  it("scopes signed full payloads and separates two sites on one pair", async () => {
    const { client, hooks, writes } = stack();
    const saved = await client.apply(await client.load(), [website, shop]);
    expect(hooks.get("id0")).toMatchObject({
      branches: ["main"],
      channels: [
        "content_types.entries.environments.prod.publish.success",
        "content_types.entries.environments.prod.unpublish.success",
        "assets.environments.prod.publish.success",
        "assets.environments.prod.unpublish.success",
      ],
      concise_payload: false,
      destinations: [
        {
          custom_header: [
            { header_name: "x-cms-gateway", value: "cms.install.www" },
          ],
          signing_method: "default",
          target_url: "https://site.example.com/api/cms/invalidate",
        },
      ],
      disabled: false,
      retry_policy: "automatic",
    });
    expect(hooks.get("id1")).toMatchObject({ disabled: true });
    await client.apply(saved, [
      shop,
      { ...website, origin: `${website.origin}/` },
    ]);
    expect(writes).toEqual(["POST /v3/webhooks", "POST /v3/webhooks"]);
  });

  it("edits and removes only recognized destinations across pages", async () => {
    const { client, hooks, writes } = stack();
    hooks.set("other", { name: "cms.install.somebody", uid: "other" });
    hooks.set("foreign", { name: "cms.another.www", uid: "foreign" });
    const saved = await client.apply(await client.load(), [website, shop]);
    expect(saved.skipped).toBe(1);
    const next = { ...shop, branch: "preview", environment: "stage" };
    const updated = await client.apply(saved, [next]);
    expect(updated.saved).toEqual([{ ...next, uid: "id3" }]);
    expect(writes.slice(2)).toEqual([
      "PUT /v3/webhooks/id3",
      "DELETE /v3/webhooks/id2",
    ]);
    expect([...hooks.keys()]).toEqual(["other", "foreign", "id3"]);
  });

  it("rejects stale edits before any deletion", async () => {
    const { client, writes } = stack();
    const old = await client.apply(await client.load(), [website]);
    await client.apply(old, [{ ...website, enabled: false }]);
    await expect(client.apply(old, [])).rejects.toThrow("changed");
    expect(writes).toHaveLength(2);
  });

  it("reloads the actual partial result after a permission failure", async () => {
    const { client, denied } = stack();
    const old = await client.apply(await client.load(), [website, shop]);
    denied.add("id1");
    await expect(client.apply(old, [])).rejects.toThrow("403");
    const remaining = await client.load();
    expect(remaining.saved).toEqual([{ ...shop, uid: "id1" }]);
  });

  it("checks all rows before issuing any writes", async () => {
    const { client, writes } = stack();
    const original = await client.load();
    expect(() =>
      plan(original, [website, { ...shop, origin: website.origin }])
    ).toThrow("unique");
    expect(() => plan(original, [{ ...shop, branch: "removed" }])).toThrow(
      "available"
    );
    await expect(
      client.apply(original, [
        website,
        { ...shop, origin: "https://user:password@example.com" },
      ])
    ).rejects.toThrow("HTTPS");
    expect(writes).toEqual([]);
  });
});
