import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import { contentTag } from "../lib/paths";
import { deliverImport, revalidationTarget } from "./delivery";

const local = {
  DATABASE_URI: "postgres://localhost/app",
  PAYLOAD_PUBLIC_URL: "http://localhost:3000",
  REVALIDATION_SECRET: "a".repeat(32),
};

describe("Payload import delivery", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps database and callback credentials in the same environment", () => {
    const remote = {
      DATABASE_URL: "postgres://example.org/app",
      PAYLOAD_PUBLIC_URL: "https://example.org",
      REVALIDATION_SECRET: "b".repeat(32),
    };
    expect(
      revalidationTarget({ DATABASE_URL: remote.DATABASE_URL }, local)
    ).toBeUndefined();
    expect(
      revalidationTarget(
        { PAYLOAD_PUBLIC_URL: remote.PAYLOAD_PUBLIC_URL },
        local
      )
    ).toBeUndefined();
    expect(
      revalidationTarget(
        { ...remote, PAYLOAD_PUBLIC_URL: "http://example.org" },
        local
      )
    ).toBeUndefined();
    expect(revalidationTarget(remote, local)).toEqual({
      secret: remote.REVALIDATION_SECRET,
      url: new URL("/api/revalidate", remote.PAYLOAD_PUBLIC_URL),
    });
  });

  it("expires the shared content tag through the selected storefront", async () => {
    const send = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        Response.json({ revalidated: true, tags: [contentTag] })
      );
    await Effect.runPromise(deliverImport(revalidationTarget({}, local), []));
    expect(send).toHaveBeenCalledWith(
      new URL("/api/revalidate", local.PAYLOAD_PUBLIC_URL),
      expect.objectContaining({
        body: JSON.stringify({ tags: [contentTag] }),
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${local.REVALIDATION_SECRET}`,
        },
      })
    );
  });

  it("runs Search even when Web confirms a different tag", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ revalidated: true, tags: ["other"] })
    );
    const search = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const failure = await Effect.runPromise(
      Effect.flip(deliverImport(revalidationTarget({}, local), [search]))
    );
    expect(search).toHaveBeenCalledOnce();
    expect(failure.userMessage).toContain("--revalidate");
  });

  it("reports both delivery failures without exposing private details", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error(local.REVALIDATION_SECRET)
    );
    const failure = await Effect.runPromise(
      Effect.flip(
        deliverImport(revalidationTarget({}, local), [
          vi
            .fn<() => Promise<void>>()
            .mockRejectedValue(new Error(local.DATABASE_URI)),
        ])
      )
    );
    expect(failure.userMessage).toContain("--revalidate");
    expect(failure.userMessage).toContain("cms search index");
    expect(failure.userMessage).not.toContain(local.REVALIDATION_SECRET);
    expect(failure.userMessage).not.toContain(local.DATABASE_URI);
  });
});
