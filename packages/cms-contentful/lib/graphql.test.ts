import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchGraphql } from "./graphql";
import { pageQuery } from "./page-query";

const result = {
  articleCollection: { items: [] },
  landingPageCollection: { items: [] },
};
const read = async (preview = false, path = "/", signal?: AbortSignal) =>
  await fetchGraphql(
    {
      environment: "master",
      space: "test",
      token: preview ? "editor" : "published",
    },
    pageQuery,
    { locale: "en-US", path, preview },
    preview,
    { signal }
  );
function transport(...responses: Response[]) {
  const request = vi
    .fn<typeof fetch>()
    .mockRejectedValue(new Error("Unexpected GraphQL request"));
  for (const response of responses) {
    request.mockResolvedValueOnce(response);
  }
  vi.stubGlobal("fetch", request);
  return request.mock.calls;
}
describe("Contentful GraphQL transport", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("cancels an in-flight delivery read when the caller aborts", async () => {
    const controller = new AbortController();
    const request = vi.fn<typeof fetch>(async (_, init) => {
      controller.abort();
      init?.signal?.throwIfAborted();
      return await Promise.resolve(Response.json({ data: result }));
    });
    vi.stubGlobal("fetch", request);
    await expect(read(false, "/", controller.signal)).rejects.toThrow(
      "editorial query"
    );
    expect(request).toHaveBeenCalledOnce();
  });

  it("registers after Contentful's HTTP 404 APQ miss and repeats the hash-only GET", async () => {
    const calls = transport(
      Response.json(
        { errors: [{ message: "PersistedQueryNotFound" }] },
        { status: 404 }
      ),
      Response.json({ data: result }),
      Response.json({ data: result })
    );
    await read();
    await read();
    expect(calls.map(([, init]) => init?.method)).toEqual([
      "GET",
      "POST",
      "GET",
    ]);
    const params = new URL(new Request(calls[0]?.[0] ?? "").url).searchParams;
    expect(params.has("query")).toBeFalsy();
    expect(params.get("extensions")).toMatch(/"sha256Hash":"[a-f0-9]{64}"/u);
    expect(calls[2]?.[0]).toBe(calls[0]?.[0]);
    expect(calls[1]?.[1]?.body).toContain("query Page");
  });

  it("sends the delivery token in the authorization header", async () => {
    const calls = transport(Response.json({ data: result }));
    await read();
    expect(
      new Set(
        calls.map(([, init]) => new Headers(init?.headers).get("authorization"))
      )
    ).toEqual(new Set(["Bearer published"]));
  });

  it("uses locale publication status for delivery and keeps preview independent", async () => {
    const calls = transport(
      Response.json({ data: result }),
      Response.json({ data: result })
    );
    await read();
    await read(true);
    expect(
      calls.map(([, init]) =>
        new Headers(init?.headers).get("X-Contentful-Locale-Based-Publishing")
      )
    ).toEqual(["true", null]);
  });

  it("keeps preview data, variables and credentials out of URLs and persistent caches", async () => {
    const calls = transport(Response.json({ data: result }));
    await read(true, "/private");
    const [url, init] = calls[0] ?? [];
    expect(new Request(url ?? "").url).not.toContain("?");
    expect(init).toMatchObject({ cache: "no-store", method: "POST" });
    expect(init?.body).toContain("/private");
    expect(init?.body).not.toContain("persistedQuery");
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer editor"
    );
  });

  it("uses POST when a hash lookup would exceed the URL limit", async () => {
    const calls = transport(Response.json({ data: result }));
    await read(false, `/${"x".repeat(3000)}`);
    expect(calls[0]?.[1]?.method).toBe("POST");
  });

  it("falls back to a full POST if GET is unsupported", async () => {
    const calls = transport(
      new Response(null, { status: 405 }),
      Response.json({ data: result })
    );
    await read();
    expect(calls.map(([, init]) => init?.method)).toEqual(["GET", "POST"]);
    expect(calls[1]?.[1]?.body).toContain("query Page");
  });

  it("limits service unavailable retries and does not retry authorization failures", async () => {
    const calls = transport(
      ...[503, 503, 503, 401].map((status) => new Response(null, { status }))
    );
    await expect(read()).rejects.toThrow("editorial query");
    expect(calls).toHaveLength(3);
    await expect(read()).rejects.toThrow("editorial query");
    expect(calls).toHaveLength(4);
  });
});
