import { signRequest } from "@contentful/node-apps-toolkit/requests";
import { ClientRequestInterceptor } from "@mswjs/interceptors/ClientRequest";
import type { ContentWrite } from "@repo/search-algolia/content-indexer";
import { localization } from "@repo/site-config";
import { ConfigProvider, Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { reindexContent } from "../cli/reindex";
import { POST } from "../routes/search-index";
import { indexContent } from "./indexer";
import { createContentSearchProjection } from "./runtime";

const interceptor = new ClientRequestInterceptor();
const batches: Promise<unknown>[] = [];
const requests: string[] = [];
let failWrite = false;

async function status(request: Request) {
  const response = await POST(request);
  return response.status;
}

const secret = "a".repeat(64);
const settings = {
  ALGOLIA_APPLICATION_ID: "app",
  ALGOLIA_CONTENT_INDEX_NAME: "site--content",
  ALGOLIA_CONTENT_WRITE_API_KEY: "write",
  CONTENTFUL_DELIVERY_TOKEN: "delivery",
  CONTENTFUL_ENVIRONMENT: "test",
  CONTENTFUL_SPACE_ID: "space",
  CONTENTFUL_WEBHOOK_SIGNING_SECRET: secret,
};
const provider = ConfigProvider.fromUnknown(settings);
const path = "/api/cms/search-index";
const { locales, defaultLocale } = localization;
const bilingual = {
  environment: "test",
  locales: ["en-US", "fr-FR"],
  maxRecordBytes: 10_000,
  space: "space",
  token: "delivery",
};
const article = {
  __typename: "Article",
  body: {
    json: {
      content: [
        {
          content: [
            {
              nodeType: "text",
              marks: [],
              value: "Inspect equipment",
              data: {},
            },
          ],
          data: {},
          nodeType: "paragraph",
        },
      ],
      data: {},
      nodeType: "document",
    },
  },
  image: {
    __typename: "Asset",
    description: "Example",
    height: 300,
    sys: { id: "image" },
    url: "https://example.com/image.jpg",
    width: 400,
  },
  path: "/guide",
  summary: "Summary",
  sys: { id: "a", publishedAt: "2026-02-20T00:00:00Z" },
  title: "Checklist",
};
const delivery = vi.fn<typeof fetch>();
const write = vi
  .fn<(changes: ContentWrite[]) => Promise<number>>()
  .mockResolvedValue(42);

const graph = (data: unknown) => Response.json({ data });
function variables(input: Parameters<typeof fetch>[0]) {
  const params = new URL(new Request(input).url).searchParams;
  return z
    .object({
      locale: z.string(),
      article: z.boolean().optional(),
      skip: z.number().optional(),
    })
    .parse(JSON.parse(params.get("variables") ?? "null"));
}
function publishedArticle() {
  return graph({ entryCollection: { items: [article] } });
}
function missingArticle() {
  return graph({ entryCollection: { items: [] } });
}
function webhook(
  action = "publish",
  type = "article",
  environment = "test",
  fieldStatus?: Record<string, string>,
  id = "a"
) {
  const body = JSON.stringify({
    sys: {
      contentType: type ? { sys: { id: type } } : undefined,
      environment: { sys: { id: environment } },
      fieldStatus: fieldStatus && { "*": fieldStatus },
      id,
      space: { sys: { id: "space" } },
      updatedAt: "2026-02-01T00:00:00Z",
    },
  });
  const headers = { "x-contentful-topic": `ContentManagement.Entry.${action}` };
  const signed = signRequest(secret, { body, headers, method: "POST", path });
  return new Request(`https://example.com${path}`, {
    body,
    headers: { ...headers, ...signed },
    method: "POST",
  });
}
describe("published Content indexing", () => {
  beforeEach(() => {
    vi.stubEnv("ALGOLIA_MAX_RECORD_BYTES", undefined);
    for (const [key, value] of Object.entries(settings)) {
      vi.stubEnv(key, value);
    }
    vi.stubGlobal("fetch", delivery);
    interceptor.apply();
    interceptor.on("request", ({ request, controller }) => {
      requests.push(new URL(request.url).pathname);
      if (request.method === "POST") {
        batches.push(request.json());
        controller.respondWith(
          failWrite
            ? Response.json({ message: "private" }, { status: 403 })
            : Response.json({ objectIDs: [], taskID: 42 })
        );
      } else {
        controller.respondWith(Response.json({ status: "published" }));
      }
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    delivery.mockReset();
    write.mockClear();
    interceptor.dispose();
    batches.length = 0;
    requests.length = 0;
    failWrite = false;
  });

  it("uses identical records for signed publications and CLI repair of a dotted ID", async () => {
    const id = "article.123";
    delivery.mockImplementation(async (input) => {
      const { locale } = variables(input);
      const item = { ...article, sys: { ...article.sys, id } };
      return await Promise.resolve(
        graph({
          entryCollection: {
            items: [{ ...item, title: `Checklist ${locale}` }],
          },
        })
      );
    });
    await expect(
      status(webhook("publish", "article", "test", undefined, id))
    ).resolves.toBe(200);
    await expect(
      Effect.runPromise(reindexContent({ dryRun: false, entry: id }, provider))
    ).resolves.toContain(`${locales.length} upserts`);
    expect(requests).toEqual([
      "/1/indexes/site--content/batch",
      "/1/indexes/site--content/batch",
      "/1/indexes/site--content/task/42",
    ]);
    const [first, second] = await Promise.all(batches);
    expect(first).toEqual(second);
    expect(first).toMatchObject({
      requests: locales.map((locale) => ({
        action: "updateObject",
        body: {
          contentCard: {
            contentType: "article",
            id,
            image: { altText: "Example" },
            path: "/guide",
            summary: "Summary",
            title: `Checklist ${locale}`,
          },
          locales: [locale],
          objectID: `ctfl:space:test:${id}:${locale}`,
          searchText: "Inspect equipment",
        },
      })),
    });
  });

  it.each([undefined, "800", "20000"])(
    "applies the same record budget to signed publications and CLI repairs with ALGOLIA_MAX_RECORD_BYTES=%s",
    async (value) => {
      const limit = value === undefined ? 10_000 : Number(value);
      const id = `budget-${limit}`;
      vi.stubEnv("ALGOLIA_MAX_RECORD_BYTES", value);
      const config =
        value === undefined
          ? provider
          : ConfigProvider.fromUnknown({
              ...settings,
              ALGOLIA_MAX_RECORD_BYTES: value,
            });
      const item = {
        ...article,
        sys: { ...article.sys, id },
        summary: "x".repeat(25_000),
      };
      delivery.mockImplementation(
        async () =>
          await Promise.resolve(graph({ entryCollection: { items: [item] } }))
      );
      await expect(
        status(webhook("publish", "article", "test", undefined, id))
      ).resolves.toBe(200);
      await Effect.runPromise(
        reindexContent({ dryRun: false, entry: id }, config)
      );
      const [first, second] = await Promise.all(batches);
      expect(first).toEqual(second);
      const { requests: records } = z
        .object({
          requests: z.array(z.object({ body: z.record(z.unknown()) })),
        })
        .parse(first);
      expect(records).toHaveLength(locales.length);
      for (const { body } of records) {
        expect(Buffer.byteLength(JSON.stringify(body))).toBe(limit);
      }
    }
  );

  it.each(["0", "-1", "1.5", "10kb", "100001"])(
    "rejects invalid record budget %s before fetching content",
    async (value) => {
      const config = ConfigProvider.fromUnknown({
        ...settings,
        ALGOLIA_MAX_RECORD_BYTES: value,
      });
      await expect(
        Effect.runPromise(reindexContent({ dryRun: true }, config))
      ).rejects.toThrow("ALGOLIA_MAX_RECORD_BYTES");
      expect(delivery).not.toHaveBeenCalled();
    }
  );

  it("keeps escaped and multibyte card text within the serialized record budget", async () => {
    const summary = 'é"🚲\n'.repeat(2000);
    const item = {
      ...article,
      summary,
      image: { ...article.image, description: summary },
    };
    delivery.mockResolvedValueOnce(
      graph({ entryCollection: { items: [item] } })
    );
    await indexContent(
      { ...bilingual, locales: [defaultLocale] },
      { entry: "a" },
      write
    );
    const change = write.mock.calls[0]?.[0][0];
    if (change?.action !== "updateObject") {
      throw new Error("Expected a published card.");
    }
    expect(Buffer.byteLength(JSON.stringify(change.body))).toBeLessThanOrEqual(
      bilingual.maxRecordBytes
    );
    expect(change.body.contentCard.summary.length).toBeGreaterThan(0);
    expect(summary.startsWith(change.body.contentCard.summary)).toBeTruthy();
    expect(change.body.contentCard.summary).not.toMatch(/\p{Surrogate}/u);
  });

  it("rejects oversized required fields even during a dry run", async () => {
    const item = { ...article, title: "é".repeat(5000) };
    delivery.mockResolvedValueOnce(
      graph({ entryCollection: { items: [item] } })
    );
    await expect(
      Effect.runPromise(
        reindexContent(
          { dryRun: true, entry: "a", locales: [defaultLocale] },
          provider
        )
      )
    ).rejects.toThrow("entry a exceeds");
    expect(requests).toHaveLength(0);
  });

  it("keeps the published French translation and resolves fallback text on an English publish", async () => {
    delivery.mockImplementation(async (input) => {
      const { locale } = variables(input);
      const localized =
        locale === "fr-FR"
          ? {
              ...article,
              title: "Entretien",
              path: "/entretien",
              sys: { id: "a", publishedAt: "2026-01-01T00:00:00Z" },
            }
          : article;
      return await Promise.resolve(
        graph({ entryCollection: { items: [localized] } })
      );
    });
    await indexContent(
      bilingual,
      {
        entry: "a",
        event: "publish",
        timestamp: article.sys.publishedAt,
        statuses: { "en-US": "published", "fr-FR": "changed" },
      },
      write
    );
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]).toMatchObject([
      [
        { body: { locales: ["en-US"], contentCard: { title: "Checklist" } } },
        {
          body: {
            objectID: "ctfl:space:test:a:fr-FR",
            locales: ["fr-FR"],
            contentCard: {
              title: "Entretien",
              path: "/entretien",
              summary: "Summary",
            },
          },
        },
      ],
    ]);
    expect(
      createContentSearchProjection("content").filters({ locale: "fr-FR" })
    ).toEqual([{ attribute: "locales", values: ["fr-FR"] }]);
  });

  it("removes only the withdrawn translation and leaves the other record live", async () => {
    delivery.mockImplementation(
      async (input) =>
        await Promise.resolve(
          variables(input).locale === "fr-FR"
            ? missingArticle()
            : publishedArticle()
        )
    );
    await indexContent(
      bilingual,
      {
        entry: "a",
        event: "unpublish",
        timestamp: new Date(Date.now() - 30_000).toISOString(),
      },
      write
    );
    expect(write).toHaveBeenCalledExactlyOnceWith([
      {
        action: "deleteObject",
        body: { objectID: "ctfl:space:test:a:fr-FR" },
      },
    ]);
  });

  it("retries a fresh unpublish when a sibling was already missing and Delivery still serves the old entry", async () => {
    const selection = {
      entry: "a",
      event: "unpublish",
      timestamp: new Date().toISOString(),
    } as const;
    delivery
      .mockResolvedValueOnce(publishedArticle())
      .mockResolvedValueOnce(missingArticle());
    await expect(indexContent(bilingual, selection, write)).rejects.toThrow(
      "Removal is not visible"
    );
    expect(write).not.toHaveBeenCalled();
    delivery
      .mockResolvedValueOnce(missingArticle())
      .mockResolvedValueOnce(missingArticle());
    await expect(
      indexContent(bilingual, selection, write)
    ).resolves.toMatchObject({ deletes: 2 });
    expect(write).toHaveBeenCalledOnce();
  });

  it("retries the whole entry when a published translation is missing or the locale read fails", async () => {
    const selection = {
      entry: "a",
      event: "publish",
      statuses: { "fr-FR": "published" },
    } as const;
    delivery.mockImplementation(
      async (input) =>
        await Promise.resolve(
          variables(input).locale === "fr-FR"
            ? missingArticle()
            : publishedArticle()
        )
    );
    await expect(indexContent(bilingual, selection, write)).rejects.toThrow(
      "fr-FR"
    );
    delivery.mockImplementation(
      async (input) =>
        await Promise.resolve(
          variables(input).locale === "fr-FR"
            ? Response.json({ errors: [{ message: "unavailable" }] })
            : publishedArticle()
        )
    );
    await expect(indexContent(bilingual, selection, write)).rejects.toThrow(
      "editorial query"
    );
    expect(write).not.toHaveBeenCalled();
  });

  it("scans independently paginated published collections for all workspace locales by default", async () => {
    delivery.mockImplementation(
      async () =>
        await Promise.resolve(
          graph({ articles: { items: [article], total: 1 } })
        )
    );
    const report = await Effect.runPromise(
      reindexContent({ dryRun: true, type: "article" }, provider)
    );
    expect(delivery.mock.calls.map(([input]) => variables(input))).toEqual(
      locales.map((locale) => ({ locale, article: true, skip: 0 }))
    );
    expect(report).toContain(`${locales.length} upserts`);
    expect(requests).toHaveLength(0);
  });

  it("limits targeted repairs to configured locales and rejects unknown selections before reading", async () => {
    await expect(
      Effect.runPromise(
        reindexContent(
          { dryRun: false, entry: "a", locales: ["unconfigured"] },
          provider
        )
      )
    ).rejects.toThrow("--locale");
    expect(delivery).not.toHaveBeenCalled();
    const selected =
      locales.find((locale: string) => locale === "fr-FR") ?? defaultLocale;
    delivery.mockResolvedValueOnce(missingArticle());
    await Effect.runPromise(
      reindexContent(
        {
          dryRun: false,
          entry: "a",
          locales: [selected, selected],
        },
        provider
      )
    );
    expect(delivery).toHaveBeenCalledOnce();
    await expect(batches[0]).resolves.toEqual({
      requests: [
        {
          action: "deleteObject",
          body: { objectID: `ctfl:space:test:a:${selected}` },
        },
      ],
    });
  });

  it("registers an uncached published query on a persisted query miss", async () => {
    delivery
      .mockResolvedValueOnce(
        Response.json(
          { errors: [{ message: "PersistedQueryNotFound" }] },
          { status: 404 }
        )
      )
      .mockResolvedValueOnce(graph({ entryCollection: { items: [article] } }));
    await Effect.runPromise(
      reindexContent(
        { dryRun: true, entry: "a", locales: [defaultLocale] },
        provider
      )
    );
    const registration = delivery.mock.calls[1]?.[1];
    expect(registration).toMatchObject({ cache: "no-store", method: "POST" });
    expect(registration?.body).toContain("preview: false");
  });

  it("returns a retryable response when Algolia rejects a write", async () => {
    failWrite = true;
    delivery.mockImplementation(
      async () => await Promise.resolve(publishedArticle())
    );
    const request = webhook();
    const retry = request.clone();
    const duplicate = request.clone();
    const response = await POST(request);
    expect(response.status).toBe(503);
    await expect(response.text()).resolves.not.toContain("private");
    failWrite = false;
    await expect(status(retry)).resolves.toBe(200);
    await expect(status(duplicate)).resolves.toBe(401);
  });

  it("ignores child publications and rejects forged or misrouted requests before reading", async () => {
    const altered = webhook();
    altered.headers.set(
      "x-contentful-topic",
      "ContentManagement.Entry.unpublish"
    );
    await expect(status(altered)).resolves.toBe(401);
    await expect(status(webhook("publish", "article", "other"))).resolves.toBe(
      403
    );
    await expect(status(webhook("publish", "hero"))).resolves.toBe(204);
    expect(delivery).not.toHaveBeenCalled();
    expect(requests).toHaveLength(0);
  });

  it("removes all unpublished translations and ignores a stale unpublish after republication", async () => {
    delivery.mockImplementation(
      async () => await Promise.resolve(missingArticle())
    );
    await expect(status(webhook("unpublish", ""))).resolves.toBe(200);
    delivery.mockImplementation(
      async () => await Promise.resolve(publishedArticle())
    );
    await expect(status(webhook("unpublish"))).resolves.toBe(200);
    await expect(Promise.all(batches)).resolves.toEqual([
      {
        requests: locales.map((locale) => ({
          action: "deleteObject",
          body: { objectID: `ctfl:space:test:a:${locale}` },
        })),
      },
    ]);
  });

  it("requests retry on delivery lag and never deletes on a failed read", async () => {
    delivery.mockImplementation(
      async () => await Promise.resolve(missingArticle())
    );
    await expect(status(webhook())).resolves.toBe(503);
    delivery.mockImplementation(
      async () =>
        await Promise.resolve(
          Response.json({ errors: [{ message: "unavailable" }] })
        )
    );
    await expect(status(webhook("unpublish", ""))).resolves.toBe(503);
    expect(requests).toHaveLength(0);
  });

  it("rejects a delivery that still exposes a locale marked draft", async () => {
    delivery.mockImplementation(
      async () => await Promise.resolve(publishedArticle())
    );
    const request = webhook("publish", "article", "test", {
      [defaultLocale]: "draft",
    });
    await expect(status(request)).resolves.toBe(503);
    expect(requests).toHaveLength(0);
  });

  it("uses a confirmed draft status to clear a withdrawn locale during a publish", async () => {
    delivery.mockImplementation(
      async (input) =>
        await Promise.resolve(
          variables(input).locale === "fr-FR"
            ? missingArticle()
            : publishedArticle()
        )
    );
    await indexContent(
      bilingual,
      {
        entry: "a",
        event: "publish",
        statuses: { "en-US": "published", "fr-FR": "draft" },
      },
      write
    );
    expect(write.mock.calls[0]?.[0]).toMatchObject([
      { action: "updateObject", body: { objectID: "ctfl:space:test:a:en-US" } },
      { action: "deleteObject", body: { objectID: "ctfl:space:test:a:fr-FR" } },
    ]);
  });

  it("paginates a type without writes during a dry run", async () => {
    delivery
      .mockResolvedValueOnce(
        graph({ articles: { items: [article], total: 2 } })
      )
      .mockResolvedValueOnce(
        graph({
          articles: { items: [{ ...article, sys: { id: "b" } }], total: 2 },
        })
      );
    const report = await Effect.runPromise(
      reindexContent(
        { dryRun: true, type: "article", locales: [defaultLocale] },
        provider
      )
    );
    expect(report).toContain("2 upserts");
    expect(delivery).toHaveBeenCalledTimes(2);
    const [url, init] = delivery.mock.calls[1] ?? [];
    expect(init).toMatchObject({ cache: "no-store", method: "GET" });
    expect(variables(url ?? "")).toMatchObject({
      article: true,
      locale: defaultLocale,
      skip: 1,
    });
    expect(requests).toHaveLength(0);
  });

  it.each([
    "/guide/",
    "/guides//intro",
    "/guides/../intro",
    "/api/draft",
    `/${defaultLocale}/guide`,
  ])(
    "rejects an unreachable CMS path %s before webhook or CLI writes",
    async (entryPath) => {
      delivery.mockImplementation(
        async () =>
          await Promise.resolve(
            graph({
              entryCollection: { items: [{ ...article, path: entryPath }] },
            })
          )
      );
      await expect(status(webhook())).resolves.toBe(503);
      await expect(
        Effect.runPromise(
          reindexContent({ dryRun: false, entry: "a" }, provider)
        )
      ).rejects.toThrow("public path");
      expect(requests).toHaveLength(0);
    }
  );

  it.each(["/", "/home"])(
    "preserves the landing page path %s when backfilling both types",
    async (pagePath) => {
      delivery
        .mockResolvedValueOnce(
          graph({ articles: { items: [article], total: 1 } })
        )
        .mockResolvedValueOnce(
          graph({
            pages: {
              items: [
                {
                  __typename: "LandingPage",
                  path: pagePath,
                  sys: { id: "home" },
                  title: "Home",
                },
              ],
              total: 1,
            },
          })
        );
      await Effect.runPromise(
        reindexContent({ dryRun: false, locales: [defaultLocale] }, provider)
      );
      expect(batches).toHaveLength(2);
      await expect(batches[1]).resolves.toMatchObject({
        requests: [
          {
            action: "updateObject",
            body: {
              contentCard: {
                contentType: "landingPage",
                path: pagePath,
                summary: "",
              },
            },
          },
        ],
      });
      const projection = createContentSearchProjection("site--content");
      expect(projection.searchableAttributes(["en-US"])).toContainEqual({
        attribute: "searchText",
        ordered: false,
      });
      expect(projection.filters({ locale: "en-US" })).toEqual([
        { attribute: "locales", values: ["en-US"] },
      ]);
    }
  );

  it("rejects ambiguous or invalid selectors before reading", async () => {
    await expect(
      Effect.runPromise(
        reindexContent({ dryRun: false, entry: "a", type: "article" }, provider)
      )
    ).rejects.toThrow("either");
    await expect(
      Effect.runPromise(
        reindexContent({ dryRun: false, type: "hero" }, provider)
      )
    ).rejects.toThrow("--type");
    expect(delivery).not.toHaveBeenCalled();
  });
});
