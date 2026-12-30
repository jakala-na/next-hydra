import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";

import { provisionMigrationGroup } from "@repo/cli-core/provision-migrations";
import { installedContentModel } from "@repo/cms-core";
import type { ContentProfile } from "@repo/cms-core";
import { makeContentRegistry } from "@repo/cms-core/migrations";
import { validateContentProfile } from "@repo/cms-core/profile";
import { Effect, Redacted } from "effect";
import { MigrationStore } from "migrate-sdk";
import { FileMigrationStore } from "migrate-sdk/stores/file";
import { InMemoryMigrationStore } from "migrate-sdk/stores/in-memory";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { menu } from "../lib/fields";
import { contentfulModel } from "./content-model";
import { contentfulDestination } from "./destination";
import type { GenerateGraphql } from "./generate";
import { managementClient } from "./management";
import { ensureModel } from "./model";
import {
  mockAppToken,
  mockEnvironment,
  starterContent,
  runWith,
  simulateSpace,
} from "./test-environment";

const client = managementClient(
  "space",
  "editorial",
  Redacted.make(mockAppToken())
);
const model = {
  ...installedContentModel(false),
  defaultLocale: "en-US",
  locales: ["en-US"] as const,
};

const linkedPage = (key: string, links: string[]) => ({
  blocks: [
    {
      key: "hero",
      links: links.map((entryKey) => ({
        entryKey,
        label: `${key} to ${entryKey}`,
      })),
      title: key,
      type: "hero",
    },
  ],
  key,
  locale: "en-US",
  path: `/${key}`,
  published: true,
  title: key,
  type: "page",
});

function profileRunner(profile: ContentProfile) {
  const store = InMemoryMigrationStore.layer();
  return async (draftOnly = false) => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const registry = yield* makeContentRegistry(
          profile,
          contentfulDestination(client, ".", draftOnly),
          store,
          {}
        );
        yield* provisionMigrationGroup(registry, "cms-content");
      })
    );
  };
}

describe("Contentful editorial import", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("preserves child link descriptions through the navigation JSON field", async () => {
    const { resources } = mockEnvironment();
    const child = {
      label: "Help",
      url: "/help",
      description: "Find a support team",
    };
    const locale = model.defaultLocale;
    await profileRunner({
      model,
      entries: [],
      assets: [],
      announcements: [],
      navigation: [
        {
          key: "main",
          locale,
          items: [{ link: { url: "/", label: "Home" }, children: [child] }],
        },
      ],
    })();
    const navigation = [...resources.values()].find(
      (item) => item.sys.contentType?.sys.id === "navigation"
    );
    const fields = z.object({ menu: z.record(menu) }).parse(navigation?.fields);
    expect(fields.menu[locale]?.items[0]?.children?.[0]).toEqual({
      title: child.label,
      href: child.url,
      description: child.description,
    });
  });

  it("provisions, links, publishes and resumes the unchanged shared profile", async () => {
    const { resources, writes } = mockEnvironment();
    const profile = starterContent(contentfulModel());
    const run = profileRunner(profile);
    await ensureModel(client, model.defaultLocale);
    await run();
    const entries = [...resources.values()].filter(
      (item) => item.sys.contentType
    );
    const byType = (type: string) =>
      entries.find((item) => item.sys.contentType?.sys.id === type);
    const hero = byType("hero");
    const home = byType("landingPage");
    const article = byType("article");
    const featured = byType("featuredArticles");
    const cta = byType("callToAction");
    const commerce =
      contentfulModel().blockTypes.includes("product-collection");
    expect(
      entries.filter((item) => item.sys.publishedVersion !== undefined)
    ).toHaveLength(commerce ? 7 : 6);
    expect(home?.fields).toMatchObject({
      components: {
        "en-US": [
          { sys: { id: hero?.sys.id } },
          ...(commerce
            ? [{ sys: { id: byType("dynamicProductCollection")?.sys.id } }]
            : []),
          { sys: { id: featured?.sys.id } },
        ],
      },
      path: { "en-US": "/" },
    });
    expect([hero?.fields, cta?.fields, featured?.fields]).toMatchObject([
      {
        actions: { "en-US": [{ sys: { id: cta?.sys.id, linkType: "Entry" } }] },
      },
      {
        internalContent: { "en-US": { sys: { id: article?.sys.id } } },
        label: { "en-US": "Read our guide" },
      },
      { articles: { "en-US": [{ sys: { id: article?.sys.id } }] } },
    ]);
    expect(writes.indexOf(`/entries/${hero?.sys.id}/published`)).toBeLessThan(
      writes.indexOf(`/entries/${home?.sys.id}/published`)
    );
    const count = writes.length;
    await run();
    expect(writes).toHaveLength(count);
  });

  it("retries a failed forward target without repeating its successful sibling or children", async () => {
    const { api, resources, writes } = mockEnvironment();
    const profile = validateContentProfile(
      {
        announcements: [],
        assets: [],
        entries: [
          linkedPage("first", ["second"]),
          linkedPage("second", ["first"]),
        ],
        model,
        navigation: [],
      },
      model
    );
    const run = profileRunner(profile);
    let attempts = 0;
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      const type = new Headers(init.headers).get("X-Contentful-Content-Type");
      if (type === "landingPage") {
        attempts += 1;
        if (attempts === 2) {
          return new Response(null, { status: 503 });
        }
      }
      return api(url, init);
    });
    await expect(run()).rejects.toThrow("Provisioning did not complete");
    const count = writes.length;
    const recovered = [...resources].find(
      ([, item]) =>
        item.sys.contentType?.sys.id === "landingPage" && item.sys.version === 1
    );
    await run();
    expect(writes.slice(count)).toEqual([
      recovered?.[0],
      `${recovered?.[0]}/published`,
    ]);
    expect(attempts).toBe(3);
    const published = [...resources.values()].filter(
      (item) => item.sys.publishedVersion !== undefined
    );
    expect(published).toHaveLength(6);
    expect(
      published.filter((item) => item.sys.contentType?.sys.id === "landingPage")
    ).toHaveLength(2);
  });

  it("keeps one page per source when a forward link fails after a self-link", async () => {
    const { api, resources } = mockEnvironment();
    const run = profileRunner(
      validateContentProfile(
        {
          announcements: [],
          assets: [],
          entries: [
            linkedPage("first", ["first", "second"]),
            linkedPage("second", []),
          ],
          model,
          navigation: [],
        },
        model
      )
    );
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      if (
        new Headers(init.headers).get("X-Contentful-Content-Type") ===
          "landingPage" &&
        z.string().parse(init.body).includes('"second"')
      ) {
        return new Response(null, { status: 503 });
      }
      return api(url, init);
    });
    await expect(run()).rejects.toThrow("Provisioning did not complete");
    vi.stubGlobal("fetch", api);
    await run();
    const entries = [...resources.values()];
    const pages = entries.filter(
      (item) => item.sys.contentType?.sys.id === "landingPage"
    );
    expect(pages).toHaveLength(2);
    const first = pages.find(
      (item) =>
        z
          .object({ path: z.object({ "en-US": z.literal("/first") }) })
          .safeParse(item.fields).success
    );
    expect(first?.sys.publishedVersion).toBeDefined();
    expect(entries).toContainEqual(
      expect.objectContaining({
        fields: {
          internalContent: {
            "en-US": {
              sys: { id: first?.sys.id, linkType: "Entry", type: "Link" },
            },
          },
          label: { "en-US": "first to first" },
        },
      })
    );
  });

  it("resumes an interrupted reciprocal page import from the file store using the original stub and child IDs", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "contentful-resume-"));
    const { api, resources, writes } = mockEnvironment();
    const profile = validateContentProfile(
      {
        announcements: [],
        assets: [],
        entries: [
          linkedPage("first", ["second"]),
          linkedPage("second", ["first"]),
        ],
        model,
        navigation: [],
      },
      model
    );
    const run = async () => {
      await Effect.runPromise(
        Effect.gen(function* () {
          const registry = yield* makeContentRegistry(
            profile,
            contentfulDestination(client, "."),
            FileMigrationStore.layer({ directory }),
            {}
          );
          yield* provisionMigrationGroup(registry, "cms-content");
        })
      );
    };
    let stubPath = "";
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      const [, endpoint] = new URL(url).pathname.split(
        "/environments/editorial"
      );
      if (
        endpoint &&
        init.method === "PUT" &&
        resources.get(endpoint)?.sys.contentType?.sys.id === "landingPage"
      ) {
        stubPath = endpoint;
        return new Response(null, { status: 503 });
      }
      return api(url, init);
    });
    try {
      await expect(run()).rejects.toThrow("Provisioning did not complete");
      expect(resources.get(stubPath)?.fields).toEqual({
        title: { "en-US": "second" },
      });
      const firstAction = [...resources.values()].find(
        (item) => item.sys.contentType?.sys.id === "callToAction"
      );
      expect(firstAction?.fields).toMatchObject({
        internalContent: {
          "en-US": {
            sys: {
              id: resources.get(stubPath)?.sys.id,
              linkType: "Entry",
              type: "Link",
            },
          },
        },
      });
      const count = writes.length;
      vi.stubGlobal("fetch", api);
      await run();
      expect(writes.slice(count)).toEqual([stubPath, `${stubPath}/published`]);
      expect(resources.get(stubPath)?.fields).toMatchObject({
        path: { "en-US": "/second" },
      });
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });

  it("retries an article publication with the saved draft and skips completed items", async () => {
    const { api, resources, writes } = mockEnvironment();
    const run = profileRunner(starterContent(contentfulModel()));
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      const [, endpoint] = new URL(url).pathname.split(
        "/environments/editorial"
      );
      if (
        endpoint?.endsWith("/published") &&
        resources.get(endpoint.replace(/\/published$/u, ""))?.sys.contentType
          ?.sys.id === "article"
      ) {
        return new Response(null, { status: 503 });
      }
      return api(url, init);
    });
    await expect(run()).rejects.toThrow("Provisioning did not complete");
    const article = [...resources.values()].find(
      (item) => item.sys.contentType?.sys.id === "article"
    );
    expect(article?.fields).toHaveProperty("body");
    expect(article?.sys.publishedVersion).toBeUndefined();
    const count = writes.length;
    vi.stubGlobal("fetch", api);
    await run();
    expect(writes[count]).toBe(`/entries/${article?.sys.id}/published`);
    expect(
      [...resources.values()].filter(
        (item) => item.sys.contentType?.sys.id === "article"
      )
    ).toHaveLength(1);
  });

  it("publishes successful drafts and retries only the failed navigation", async () => {
    const { api, resources, writes } = mockEnvironment();
    const run = profileRunner(starterContent(contentfulModel()));
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      const type = new Headers(init.headers).get("X-Contentful-Content-Type");
      return type === "navigation"
        ? new Response(null, { status: 503 })
        : api(url, init);
    });
    await expect(run()).rejects.toThrow("Provisioning did not complete");
    const article = [...resources.values()].find(
      (item) => item.sys.contentType?.sys.id === "article"
    );
    expect(writes).toContain(`/entries/${article?.sys.id}/published`);
    const start = writes.length;
    vi.stubGlobal("fetch", api);
    await run();
    const navigation = [...resources.values()].find(
      (item) => item.sys.contentType?.sys.id === "navigation"
    );
    expect(writes.slice(start)).toEqual([
      `/entries/${navigation?.sys.id}`,
      `/entries/${navigation?.sys.id}/published`,
    ]);
  });

  it.each([false, true])(
    "retries asset creation with a valid upload (expired: %s)",
    async (expired) => {
      const { api } = mockEnvironment();
      const directory = mkdtempSync(path.join(tmpdir(), "contentful-upload-"));
      try {
        const source = path.join(directory, "cover.jpg");
        writeFileSync(source, "local image bytes");
        const run = profileRunner({
          announcements: [],
          assets: [{ alt: { "en-US": "Cover" }, key: "cover", source }],
          entries: [],
          model,
          navigation: [],
        });
        let uploads = 0;
        const attempts: string[] = [];
        vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
          if (url.endsWith("/uploads")) {
            uploads += 1;
            const expiresAt = new Date(
              Date.now() + (expired && uploads === 1 ? -60_000 : 60_000)
            ).toISOString();
            return Response.json({
              sys: { expiresAt, id: `upload-${uploads}` },
            });
          }
          if (url.endsWith("/assets") && init.method === "POST") {
            attempts.push(z.string().parse(init.body));
            if (attempts.length === 1) {
              return new Response(null, { status: 503 });
            }
            return api(url, {
              ...init,
              body: JSON.stringify({
                fields: {
                  file: { "en-US": { url: "//images.example.org/cover.jpg" } },
                },
              }),
            });
          }
          return api(url, init);
        });
        await expect(run()).rejects.toThrow("Provisioning did not complete");
        await run();
        expect(uploads).toBe(expired ? 2 : 1);
        expect(attempts).toHaveLength(2);
        expect(attempts[1]).toContain(expired ? "upload-2" : "upload-1");
      } finally {
        rmSync(directory, { force: true, recursive: true });
      }
    }
  );

  it("reuses the processed asset when retrying its failed publication", async () => {
    const { api, resources, writes } = mockEnvironment();
    const base = starterContent(contentfulModel());
    const run = profileRunner({
      ...base,
      assets: [
        {
          alt: { "en-US": "Cover" },
          key: "cover",
          source: "https://example.org/cover.jpg",
        },
      ],
      entries: base.entries.map((entry) =>
        entry.type === "article" ? { ...entry, imageKey: "cover" } : entry
      ),
    });
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      if (url.includes("/assets/") && url.endsWith("/published")) {
        return new Response(null, { status: 503 });
      }
      if (url.endsWith("/assets") && init.method === "POST") {
        return api(url, {
          ...init,
          body: JSON.stringify({
            fields: {
              file: { "en-US": { url: "//images.example.org/cover.jpg" } },
            },
          }),
        });
      }
      return api(url, init);
    });
    await expect(run()).rejects.toThrow("Provisioning did not complete");
    const asset = writes.find((name) => name.startsWith("/assets/"));
    const start = writes.length;
    vi.stubGlobal("fetch", api);
    await run();
    expect(writes[start]).toBe(`${asset}/published`);
    const article = [...resources.values()].find(
      (item) => item.sys.contentType?.sys.id === "article"
    );
    expect(article?.fields).toMatchObject({
      image: {
        "en-US": { sys: { id: asset?.split("/").at(-1), linkType: "Asset" } },
      },
    });
    expect(writes).toContain(`/entries/${article?.sys.id}/published`);
  });

  it("journals an article save and conditional publish as one SDK item", async () => {
    const { resources } = mockEnvironment();
    const profile = starterContent(contentfulModel());
    const store = InMemoryMigrationStore.layer();
    const states = await Effect.runPromise(
      Effect.gen(function* () {
        const registry = yield* makeContentRegistry(
          profile,
          contentfulDestination(client, "."),
          store,
          {}
        );
        yield* provisionMigrationGroup(registry, "cms-content");
        const articles = registry
          .definitions()
          .find(({ id }) => id.endsWith("-articles"));
        if (!articles) {
          return yield* Effect.die("Missing article migration");
        }
        return yield* MigrationStore.pipe(
          Effect.flatMap((state) => state.listItemStates(articles.id)),
          Effect.provide(store)
        );
      })
    );
    const article = [...resources.values()].find(
      (item) => item.sys.contentType?.sys.id === "article"
    );
    const pathName = `/entries/${article?.sys.id}`;
    expect(states).toMatchObject([
      {
        journal: {
          process: {
            entries: [
              { value: { operation: "create", path: pathName } },
              { value: { operation: "publish", path: pathName } },
            ],
          },
        },
        status: "migrated",
        trackingRecord: { id: article?.sys.id },
      },
    ]);
  });

  it("leaves a draft-only page, its hero and its self-link unpublished", async () => {
    const { resources, writes } = mockEnvironment();
    const run = profileRunner(
      validateContentProfile(
        {
          announcements: [],
          assets: [],
          entries: [
            { ...linkedPage("private", ["private"]), published: false },
          ],
          model,
          navigation: [],
        },
        model
      )
    );
    await run();
    expect(resources.size).toBe(3);
    expect(writes.some((name) => name.endsWith("/published"))).toBeFalsy();
    const action = [...resources.values()].find(
      (item) => item.sys.contentType?.sys.id === "callToAction"
    );
    expect(action?.fields).toHaveProperty("internalContent");
  });

  it("links forward, reciprocal and self-referencing pages through Contentful draft IDs", async () => {
    const { resources, writes } = mockEnvironment();
    const profile = validateContentProfile(
      {
        announcements: [
          {
            enabled: true,
            key: "news",
            link: { entryKey: "second", label: "News" },
            locale: "en-US",
            message: "See the next page",
          },
        ],
        assets: [],
        entries: [
          linkedPage("first", ["second", "first"]),
          linkedPage("second", ["first"]),
        ],
        model,
        navigation: [],
      },
      model
    );
    const run = profileRunner(profile);
    await run(true);
    expect(writes.some((item) => item.endsWith("/published"))).toBeFalsy();
    const entries = [...resources.values()];
    const pages = entries.filter(
      (e) => e.sys.contentType?.sys.id === "landingPage"
    );
    const actions = entries.filter(
      (e) => e.sys.contentType?.sys.id === "callToAction"
    );
    expect(pages).toHaveLength(2);
    expect(actions).toHaveLength(4);
    for (const target of pages) {
      const title = z
        .object({ title: z.object({ "en-US": z.string() }) })
        .parse(target.fields).title["en-US"];
      const labels =
        title === "first"
          ? ["first to first", "second to first"]
          : ["first to second", "News"];
      for (const label of labels) {
        expect(actions).toContainEqual(
          expect.objectContaining({
            fields: {
              internalContent: {
                "en-US": {
                  sys: { id: target.sys.id, linkType: "Entry", type: "Link" },
                },
              },
              label: { "en-US": label },
            },
          })
        );
      }
    }
    const count = writes.length;
    await run();
    expect(writes.slice(count)).toEqual(
      expect.arrayContaining(
        entries.map((entry) => `/entries/${entry.sys.id}/published`)
      )
    );
    expect(writes).toHaveLength(count + entries.length);
  });

  it("keeps a curated article selection in the editor's order", async () => {
    const { resources, writes } = mockEnvironment();
    const installed = contentfulModel();
    const base = starterContent(installed);
    const guide = base.entries.find((entry) => entry.type === "article");
    if (!guide) {
      throw new Error("Expected a guide");
    }
    const profile = validateContentProfile(
      {
        ...base,
        entries: [
          ...base.entries.map((entry) =>
            entry.type === "article"
              ? entry
              : {
                  ...entry,
                  blocks: [
                    {
                      articleKeys: ["safety", guide.key],
                      key: "guides",
                      title: "Guides",
                      type: "featured-articles",
                    },
                  ],
                }
          ),
          { ...guide, key: "safety", path: "/safety", title: "Safety" },
        ],
      },
      installed
    );
    const run = profileRunner(profile);
    await run();
    const entries = [...resources.values()];
    const byType = (type: string) =>
      entries.filter((e) => e.sys.contentType?.sys.id === type);
    const [first, second] = byType("article");
    const [featured] = byType("featuredArticles");
    expect(first?.fields).toMatchObject({ title: { "en-US": guide.title } });
    expect(second?.fields).toMatchObject({ title: { "en-US": "Safety" } });
    expect(featured?.fields).toMatchObject({
      articles: {
        "en-US": [
          { sys: { id: second?.sys.id } },
          { sys: { id: first?.sys.id } },
        ],
      },
    });
    for (const article of byType("article")) {
      const published = writes.indexOf(`/entries/${article.sys.id}/published`);
      const draft = writes.lastIndexOf(`/entries/${article.sys.id}`);
      const selection = writes.indexOf(`/entries/${featured?.sys.id}`);
      expect(published).toBe(draft + 1);
      expect(published).toBeLessThan(selection);
    }
  });

  it("refuses a modified image link before activating or installing any types", async () => {
    const { resources, writes } = mockEnvironment();
    await ensureModel(client, model.defaultLocale);
    const key = "/content_types/hero";
    const hero = resources.get(key);
    const fields = z
      .array(z.object({ id: z.string() }).passthrough())
      .parse(hero?.fields);
    resources.set(key, {
      ...hero,
      fields: fields.map((field) =>
        field.id === "image" ? { ...field, linkType: "Entry" } : field
      ),
      sys: { id: "hero", version: 1 },
    });
    for (const name of resources.keys()) {
      if (name.startsWith("/entries/schema-")) {
        resources.delete(name);
      }
    }
    resources.delete("/content_types/article");
    const count = writes.length;
    await expect(ensureModel(client, model.defaultLocale)).rejects.toThrow(
      "Incompatible Contentful type hero"
    );
    expect(writes).toHaveLength(count);
  });

  it("refuses an unrelated content model before writing", async () => {
    const { resources, writes } = mockEnvironment();
    resources.set("/content_types/other", {
      fields: [],
      sys: { id: "other", version: 1 },
    });
    await expect(ensureModel(client, model.defaultLocale)).rejects.toThrow(
      "Incompatible Contentful type"
    );
    expect(writes).toHaveLength(0);
  });
});

const installation = {
  CONTENTFUL_APP_ACCESS_TOKEN: mockAppToken(),
  CONTENTFUL_ENVIRONMENT: "master",
  CONTENTFUL_SPACE_ID: "space",
};
const credentials = {
  ...installation,
  CONTENTFUL_DELIVERY_TOKEN: "delivery",
  CONTENTFUL_PREVIEW_TOKEN: "preview",
};

describe("Contentful provisioning", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the app for schema and content, resumes imports and publishes only runtime settings", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "cms-contentful-"));
    const { queries, writes } = simulateSpace(
      installation.CONTENTFUL_APP_ACCESS_TOKEN
    );
    const generate = vi.fn<GenerateGraphql>().mockResolvedValue(undefined);
    const run = runWith(credentials, generate);
    const provision = async (file: string) => {
      await run(
        "provision",
        "--state-directory",
        directory,
        "--output",
        path.join(directory, file),
        "--yes"
      );
    };
    try {
      await provision("web.env");
      const count = writes.length;
      expect(generate).toHaveBeenCalledWith(
        "space",
        "master",
        Redacted.make("delivery")
      );
      const migrate = runWith(installation);
      await migrate("migrate", "status");
      await migrate("migrate", "plan", "--space-id", "space");
      await migrate("migrate");
      await provision("next.env");
      expect(writes).toHaveLength(count);
      expect(queries).toEqual({
        delivery: ["Bearer delivery", "Bearer delivery"],
        preview: ["Bearer preview", "Bearer preview"],
      });
      const output = path.join(directory, "web.env");
      expect(statSync(output).mode.toString(8).slice(-3)).toBe("600");
      const env = parseEnv(readFileSync(output, "utf-8"));
      expect({
        ...env,
        CONTENTFUL_PREVIEW_SECRET: env.CONTENTFUL_PREVIEW_SECRET?.length,
      }).toEqual({
        CONTENTFUL_DELIVERY_TOKEN: "delivery",
        CONTENTFUL_ENVIRONMENT: "master",
        CONTENTFUL_PREVIEW_SECRET: 43,
        CONTENTFUL_PREVIEW_TOKEN: "preview",
        CONTENTFUL_SPACE_ID: "space",
      });
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });

  it.each([
    ["missing app token", { CONTENTFUL_APP_ACCESS_TOKEN: "" }],
    ["personal token", { CONTENTFUL_APP_ACCESS_TOKEN: "CFPAT-fixture" }],
    ["expired token", { CONTENTFUL_APP_ACCESS_TOKEN: mockAppToken(1) }],
    ["empty preview token", { CONTENTFUL_PREVIEW_TOKEN: " " }],
    ["missing delivery token", { CONTENTFUL_DELIVERY_TOKEN: "" }],
    [
      "reused app token",
      { CONTENTFUL_DELIVERY_TOKEN: installation.CONTENTFUL_APP_ACCESS_TOKEN },
    ],
  ] as const)(
    "rejects %s before contacting Contentful",
    async (_reason, overrides) => {
      const fetch = vi.fn<typeof globalThis.fetch>();
      vi.stubGlobal("fetch", fetch);
      const run = runWith({ ...credentials, ...overrides });
      const directory = mkdtempSync(path.join(tmpdir(), "cms-contentful-"));
      try {
        await expect(
          run("provision", "--output", path.join(directory, "web.env"), "--yes")
        ).rejects.toThrow(/Contentful|CONTENTFUL/u);
        expect(fetch).not.toHaveBeenCalled();
      } finally {
        rmSync(directory, { force: true, recursive: true });
      }
    }
  );

  it("migrates and imports into the selected sandbox with only its app token", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "cms-contentful-"));
    const { api, writes } = mockEnvironment("sandbox");
    const token = mockAppToken();
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      expect(url).toMatch(
        /^https:\/\/api\.contentful\.com\/spaces\/demo\/environments\/sandbox\//u
      );
      expect(new Headers(init.headers).get("authorization")).toBe(
        `Bearer ${token}`
      );
      return api(url, init);
    });
    const run = runWith({ CONTENTFUL_APP_ACCESS_TOKEN: token });
    const flags = ["--space-id", "demo", "--contentful-environment", "sandbox"];
    try {
      await run("migrate", ...flags);
      await run("data", "init", "--directory", directory);
      const setup = [
        "data",
        "setup",
        "--directory",
        directory,
        "--state-directory",
        path.join(directory, "state"),
        ...flags,
      ];
      const start = writes.length;
      await run(...setup, "--draft-only");
      const draftWrites = writes.slice(start);
      expect(draftWrites.length).toBeGreaterThan(0);
      expect(
        draftWrites.some((name) => name.endsWith("/published"))
      ).toBeFalsy();
      const drafted = writes.length;
      await run(...setup);
      expect(
        writes.slice(drafted).every((name) => name.endsWith("/published"))
      ).toBeTruthy();
      expect(writes).toContain("/content_types/landingPage/published");
      expect(
        writes.filter(
          (pathName) =>
            pathName.startsWith("/entries/") && pathName.endsWith("/published")
        )
      ).toHaveLength(
        contentfulModel().blockTypes.includes("product-collection") ? 7 : 6
      );
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });

  it.each(["--space-id", "--contentful-environment"])(
    "rejects a conflicting %s before fetching",
    async (flag) => {
      const fetch = vi.fn<typeof globalThis.fetch>();
      vi.stubGlobal("fetch", fetch);
      await expect(
        runWith(installation)("migrate", "status", flag, "other")
      ).rejects.toThrow(/Contentful|CONTENTFUL/u);
      expect(fetch).not.toHaveBeenCalled();
    }
  );

  it("stops before a new request when the installation token expires mid-run", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetch);
    vi.useFakeTimers();
    try {
      const scoped = managementClient(
        "space",
        "master",
        Redacted.make(mockAppToken())
      );
      await scoped.get("/entries/home");
      vi.advanceTimersByTime(600_000);
      await expect(scoped.get("/entries/home")).rejects.toThrow("expired");
      await expect(scoped.upload(new Uint8Array())).rejects.toThrow("expired");
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([401, 403])(
    "stops on HTTP %s without retrying or exposing credentials",
    async (status) => {
      const token = mockAppToken();
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValue(new Response(token, { status }));
      vi.stubGlobal("fetch", fetch);
      const scoped = managementClient("space", "master", Redacted.make(token));
      const request = scoped.get("/entries/home");
      await expect(request).rejects.toThrow(
        status === 401 ? "fresh app token" : "permissions"
      );
      await expect(request).rejects.not.toThrow(token);
      expect(fetch).toHaveBeenCalledOnce();
    }
  );
});
