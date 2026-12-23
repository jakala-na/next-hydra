import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { cmsProxy } from "../proxy";
import { getLivePreviewHash } from "./live-preview";

describe("Contentstack preview scope", () => {
  it("does not consult preview headers on a published request", async () => {
    const draft = vi.fn<() => Promise<{ isEnabled: boolean }>>();
    draft.mockResolvedValue({ isEnabled: false });
    const headers = vi.fn<() => Promise<Headers>>();
    await expect(getLivePreviewHash(draft, headers)).resolves.toBeUndefined();
    expect(headers).not.toHaveBeenCalled();
  });

  it("accepts the editor URL token only on the forwarded request", async () => {
    const url = "https://app.example/guide?live_preview=editor&redirected=true";
    const response = cmsProxy(
      new NextRequest(url, { headers: { "x-live-preview": "client" } })
    );
    expect(response?.headers.get("x-live-preview")).toBeNull();
    const forwarded = response?.headers.get(
      "x-middleware-request-x-live-preview"
    );
    expect(forwarded).toBe("editor");
    const draft = vi.fn<() => Promise<{ isEnabled: boolean }>>();
    draft.mockResolvedValue({ isEnabled: true });
    const headers = vi.fn<() => Promise<Headers>>();
    headers.mockResolvedValue(
      new Headers({ "x-live-preview": forwarded ?? "" })
    );
    await expect(getLivePreviewHash(draft, headers)).resolves.toBe("editor");
  });

  it("overwrites stale preview headers across middleware merges", async () => {
    const response = cmsProxy(
      new NextRequest("https://app.example/guide", {
        headers: { "x-live-preview": "client" },
      })
    );
    const override = response?.headers.get(
      "x-middleware-request-x-live-preview"
    );
    expect(override).toBe("");
    const draft = vi.fn<() => Promise<{ isEnabled: boolean }>>();
    draft.mockResolvedValue({ isEnabled: true });
    const headers = vi.fn<() => Promise<Headers>>();
    headers.mockResolvedValue(
      new Headers({ "x-live-preview": override ?? "client" })
    );
    await expect(getLivePreviewHash(draft, headers)).resolves.toBeUndefined();
  });
});
