import { readAll } from "@repo/cms-core/invalidation";
import { describe, expect, it, vi } from "vitest";

import { parseGateways, planWebhooks } from "./gateways";
import type { HookAdapter, RemoteHook } from "./gateways";
import { invalidateWebhook } from "./invalidate-webhook";

const row = {
  environment: "production",
  id: "web",
  origin: "https://site.example.com",
};
const config = { gateways: [row], project: "demo" };
const name = "cms.demo.web";
const existing: RemoteHook = {
  active: true,
  name,
  owner: name,
  scope: row.environment,
  topics: ["a", "b"],
  uid: "remote",
  url: `${row.origin}${invalidateWebhook.path}`,
  valid: true,
};
const options = { apply: false, prune: false, refresh: false };

function adapter(records: RemoteHook[]): HookAdapter {
  return {
    list: vi.fn<HookAdapter["list"]>().mockResolvedValue(records),
    prepare: vi.fn<HookAdapter["prepare"]>().mockResolvedValue({
      body: {},
      scope: row.environment,
      topics: ["b", "a"],
    }),
    remove: vi.fn<HookAdapter["remove"]>(),
    save: vi.fn<HookAdapter["save"]>(),
    signing: vi.fn<HookAdapter["signing"]>().mockResolvedValue({
      action: "retain",
      name: "signing",
      scope: "space",
      url: "https://api.contentful.com",
    }),
  };
}

describe("webhook planning", () => {
  it("leaves space signing alone when disabling or retiring all destinations", async () => {
    const cms = adapter([existing]);
    const disabled = await planWebhooks(
      { ...config, gateways: [{ ...row, enabled: false }] },
      cms,
      options
    );
    const retired = await planWebhooks({ ...config, gateways: [] }, cms, {
      ...options,
      prune: true,
    });
    expect(disabled.map((change) => change.action)).toEqual(["update"]);
    expect(retired.map((change) => change.action)).toEqual(["remove"]);
    expect(cms.signing).not.toHaveBeenCalled();
  });

  it("rejects collisions, credential-bearing URLs, duplicates and unknown fields", async () => {
    for (const gateways of [
      [row, row],
      [row, { ...row, id: "other" }],
      [{ ...row, origin: "https://user:pass@site.example.com" }],
      [{ ...row, token: "hidden" }],
    ]) {
      expect(() =>
        parseGateways(JSON.stringify({ ...config, gateways }))
      ).toThrow(/origin|Duplicate|JSON/u);
    }
    const cms = adapter([{ ...existing, owner: undefined }]);
    await expect(planWebhooks(config, cms, options)).rejects.toThrow(
      "ownership"
    );
    expect(cms.save).not.toHaveBeenCalled();
  });

  it("requires a nonempty set of installed webhook IDs when specified", () => {
    for (const [webhooks, error] of [
      [[], /JSON/u],
      [["missing"], /Unknown webhook/u],
      [[invalidateWebhook.id, invalidateWebhook.id], /Duplicate webhook/u],
    ] as const) {
      expect(() =>
        parseGateways(
          JSON.stringify({ ...config, gateways: [{ ...row, webhooks }] })
        )
      ).toThrow(error);
    }
  });

  it("diffs by project and owner, defers writes, and limits pruning to owned IDs", async () => {
    const orphan = {
      ...existing,
      name: "cms.demo.orphan",
      owner: "cms.demo.orphan",
      uid: "old",
    };
    const cms = adapter([
      existing,
      orphan,
      { ...existing, name: "cms.demo.custom", owner: undefined },
      { ...existing, name: "cms.other.web", owner: "cms.other.web" },
    ]);
    const plan = await planWebhooks(config, cms, options);
    expect(plan.map((x) => x.action)).toEqual([
      "retain",
      "unchanged",
      "retain",
    ]);
    const changed = await planWebhooks(
      { ...config, gateways: [{ ...row, origin: "https://new.example.com" }] },
      cms,
      { ...options, prune: true }
    );
    expect(changed.map((x) => x.action)).toEqual([
      "retain",
      "update",
      "remove",
    ]);
    expect(cms.remove).not.toHaveBeenCalled();
    await changed[2]?.write?.();
    expect(cms.remove).toHaveBeenCalledExactlyOnceWith(orphan);
    expect(cms.save).not.toHaveBeenCalled();
  });

  it("refuses to treat an incomplete inventory as a plan", async () => {
    await expect(
      readAll(
        vi
          .fn<() => Promise<{ items: string[]; total: number }>>()
          .mockResolvedValueOnce({ items: ["a"], total: 2 })
          .mockResolvedValue({ items: [], total: 2 })
      )
    ).rejects.toThrow("Incomplete");
  });
});
