import {
  assert,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

const query = "query Page($id: ID!) { page(id: $id) { title } }";
const success = () => Response.json({ data: { page: { title: "Home" } } });
const token = () => Response.json({ access_token: "viewer-token" });

const registrationBody = z.object({
  extensions: z.object({
    persistedQuery: z.object({
      sha256Hash: z.string().regex(/^[a-f0-9]{64}$/u),
    }),
  }),
  query: z.string().includes("query Page"),
});

async function registrationHash(request: Request) {
  expect(request.url).toBe("https://cms.example/graphql");
  expect(request.headers.get("authorization")).toBe("Bearer viewer-token");
  const body = registrationBody.parse(await request.json());
  return body.extensions.persistedQuery.sha256Hash;
}

function checkLookup(request: Request, hash: string, id: string) {
  const params = new URL(request.url).searchParams;
  expect(request.headers.has("authorization")).toBeFalsy();
  expect(params.has("query")).toBeFalsy();
  expect(params.get("variables")).toBe(JSON.stringify({ id }));
  expect(JSON.parse(params.get("extensions") ?? "{}")).toEqual({
    persistedQuery: { sha256Hash: hash, version: 1 },
  });
}

describe("Drupal automatic persisted queries", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("DRUPAL_BASE_URL", "https://cms.example");
    vi.stubEnv("DRUPAL_VIEWER_CLIENT_ID", "viewer");
    vi.stubEnv("DRUPAL_VIEWER_CLIENT_SECRET", "viewer-fixture");
    vi.stubEnv("DRUPAL_PREVIEWER_CLIENT_ID", "previewer");
    vi.stubEnv("DRUPAL_PREVIEWER_CLIENT_SECRET", "previewer-fixture");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("registers a missing hash once and reuses it across variables without credentials", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ errors: [{ message: "PersistedQueryNotFound" }] })
      )
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(success())
      .mockResolvedValueOnce(success());
    vi.stubGlobal("fetch", request);
    const { graphqlClient } = await import("./client");
    const client = graphqlClient();
    const first = await client.query(query, { id: "1" });
    const second = await client.query(query, { id: "2" });
    expect(first.data).toEqual({ page: { title: "Home" } });
    expect(second.data).toEqual(first.data);

    const requests = request.mock.calls.map(
      ([url, init]) => new Request(url, init)
    );
    const [lookup, oauth, registration, repeat] = requests;
    assert(lookup && oauth && registration && repeat);
    expect(requests.map((req) => req.method)).toEqual([
      "GET",
      "POST",
      "POST",
      "GET",
    ]);
    expect(oauth.url).toBe("https://cms.example/oauth/token");
    const hash = await registrationHash(registration);
    checkLookup(lookup, hash, "1");
    checkLookup(repeat, hash, "2");
  });

  it.each([401, 403, 405])(
    "falls back to authenticated POSTs after HTTP %i",
    async (status) => {
      const request = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(null, { status }))
        .mockResolvedValueOnce(token())
        .mockResolvedValueOnce(success())
        .mockResolvedValueOnce(success());
      vi.stubGlobal("fetch", request);
      const { graphqlClient } = await import("./client");
      const client = graphqlClient();
      await client.query(query, { id: "1" });
      await client.query(query, { id: "2" });
      expect(request.mock.calls.map(([, init]) => init?.method)).toEqual([
        "GET",
        "POST",
        "POST",
        "POST",
      ]);
      for (const [url, init] of request.mock.calls.slice(2)) {
        expect(url).toBe("https://cms.example/graphql");
        expect(new Headers(init?.headers).get("authorization")).toBe(
          "Bearer viewer-token"
        );
        expect(init?.body).toContain("query Page");
        expect(init?.body).not.toContain("persistedQuery");
      }
    }
  );

  it("keeps long variables and preview tokens out of URLs", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(success())
      .mockResolvedValueOnce(Response.json({ access_token: "previewer-token" }))
      .mockResolvedValueOnce(success());
    vi.stubGlobal("fetch", request);
    const { graphqlClient } = await import("./client");
    await graphqlClient().query(query, { id: "1".repeat(2100) });
    await graphqlClient(true).query(
      query,
      { id: "preview-token" },
      { preferGetMethod: true }
    );
    expect(request.mock.calls.map(([, init]) => init?.method)).toEqual([
      "POST",
      "POST",
      "POST",
      "POST",
    ]);
    const last = request.mock.lastCall;
    assert(last);
    const [url, preview] = last;
    expect(url).toBe("https://cms.example/graphql");
    expect(new Headers(preview?.headers).get("authorization")).toBe(
      "Bearer previewer-token"
    );
    expect(preview?.body).toContain("preview-token");
    expect(preview?.body).not.toContain("persistedQuery");
  });
});
