import { createComponentMetadataHandler } from "@drupal-canvas/headless/components-endpoint/handler";
import { afterEach, describe, expect, it, vi } from "vitest";

import { graphqlClient } from "./client";
import { fetchDrupal, fetchDrupalRead } from "./fetch-drupal";

const origin = "https://cms.example";
const answering = (...statuses: readonly number[]) => {
  const fetchMock = vi.fn<typeof fetch>();
  for (const status of statuses) {
    fetchMock.mockResolvedValueOnce(new Response(null, { status }));
  }
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("Drupal transport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("replays a read with its original body while the container starts", async () => {
    const bodies: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      bodies.push(await new Request(input, init).text());
      return new Response(null, { status: bodies.length === 3 ? 200 : 503 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const request = new Request(origin, { body: "query", method: "POST" });
    await expect(fetchDrupalRead(request)).resolves.toHaveProperty(
      "status",
      200
    );
    expect(bodies).toStrictEqual(["query", "query", "query"]);
  });

  it("bounds attempts when Drupal stays unavailable", async () => {
    const fetchMock = answering(503, 503, 503);
    await expect(fetchDrupalRead(origin)).resolves.toHaveProperty(
      "status",
      503
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("passes other errors through and never replays single-use assertions", async () => {
    const fetchMock = answering(401, 503);
    await expect(fetchDrupalRead(origin)).resolves.toHaveProperty(
      "status",
      401
    );
    await expect(
      fetchDrupal(origin, { method: "POST" })
    ).resolves.toHaveProperty("status", 503);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries GraphQL reads but sends mutations once", async () => {
    vi.stubEnv("DRUPAL_BASE_URL", origin);
    vi.stubEnv("DRUPAL_VIEWER_CLIENT_ID", "viewer");
    vi.stubEnv("DRUPAL_VIEWER_CLIENT_SECRET", "viewer-fixture");
    vi.stubEnv("DRUPAL_PREVIEWER_CLIENT_ID", "previewer");
    vi.stubEnv("DRUPAL_PREVIEWER_CLIENT_SECRET", "previewer-fixture");
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ access_token: "viewer-token" }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ data: { title: "Example" } }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", request);

    const client = graphqlClient();
    const query = await client.query("query Read { title }", {});
    expect(query.data).toEqual({ title: "Example" });
    const mutation = await client.mutation("mutation Write { save }", {});
    expect(mutation.error).toBeDefined();
    expect(request).toHaveBeenCalledTimes(5);
    const headers = request.mock.calls.map(
      ([, options]) => new Headers(options?.headers)
    );
    expect(
      headers
        .slice(2)
        .every((entry) => entry.get("authorization") === "Bearer viewer-token")
    ).toBeTruthy();
  });

  it("redeems metadata assertions with the server transport", async () => {
    vi.stubEnv("DRUPAL_BASE_URL", origin);
    const fetchMock = answering(401);
    const handler = createComponentMetadataHandler({
      config: () => ({ baseUrl: origin }),
      fetchImpl: fetchDrupal,
    });
    const response = await handler.GET(
      new Request("https://web.example/api/canvas/components", {
        headers: { authorization: "Bearer invalid-assertion" },
      })
    );
    expect(response.ok).toBeFalsy();
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
