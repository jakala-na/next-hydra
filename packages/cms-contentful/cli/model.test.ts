import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Redacted } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { definition } from "../migrations/types";
import { contentfulModel } from "./content-model";
import { managementClient } from "./management";
import { ensureModel, migrationStatus, planModel } from "./model";
import { createScript, discover } from "./scripts";
import { mockAppToken, mockEnvironment } from "./test-environment";

const client = managementClient(
  "space",
  "editorial",
  Redacted.make(mockAppToken())
);
const locale = "en-US";
const blockTypes = [
  "hero",
  "richTextBlock",
  "featuredArticles",
  ...(contentfulModel().blockTypes.includes("product-collection")
    ? ["dynamicProductCollection"]
    : []),
];
const baseline = "2026-12-18-120000-create-editorial-types";
const receipt = "/entries/schema-2026-12-18-120000";
const pathReceipt = "/entries/schema-2026-12-23-120000";
const navigation = "/content_types/navigation";

describe("Contentful schema migrations", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("plans the full installation without writes", async () => {
    const { writes } = mockEnvironment();
    const plan = await planModel(client, locale);
    expect(plan).toMatchObject({
      current: null,
      ledger: "install",
    });
    expect(JSON.stringify(plan.migrations[0]?.preview)).toContain(
      "Create Content Type navigation"
    );
    expect(plan.migrations.map(({ key }) => key)).toEqual(plan.pending);
    expect(writes).toEqual([]);
  });

  it("creates navigation and rich text fields on first activation", async () => {
    const { resources } = mockEnvironment();
    await ensureModel(client, locale);
    for (const type of ["article", ...blockTypes]) {
      const key = `/content_types/${type}`;
      const body = definition
        .parse(resources.get(key))
        .fields.find((field) => field.id === "body");
      expect(body?.validations).toEqual([
        { enabledMarks: ["bold", "italic"] },
        {
          enabledNodeTypes: [
            "heading-2",
            "heading-3",
            "heading-4",
            "asset-hyperlink",
            "embedded-asset-block",
            "embedded-entry-block",
            "embedded-entry-inline",
            "entry-hyperlink",
            "hyperlink",
          ],
        },
        {
          nodes: {
            "embedded-entry-block": [{ linkContentType: blockTypes }],
            "embedded-entry-inline": [
              { linkContentType: ["article", "landingPage"] },
            ],
            "entry-hyperlink": [
              { linkContentType: ["article", "landingPage"] },
            ],
          },
        },
      ]);
    }
    expect(resources.get(navigation)?.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "brandName" }),
        expect.objectContaining({ id: "footerDescription" }),
      ])
    );
  });

  it("requires unique public paths and accepts the root and decoded nested paths", async () => {
    const { resources } = mockEnvironment();
    await ensureModel(client, locale);
    for (const id of ["article", "landingPage"]) {
      const { fields } = definition.parse(
        resources.get(`/content_types/${id}`)
      );
      const field = fields.find((item) => item.id === "path");
      const validations = field?.validations ?? [];
      expect(validations).toContainEqual(
        expect.objectContaining({ unique: true })
      );
      const pattern = (key: string) => {
        const rule = validations.find((item) => item[key] !== undefined);
        const { pattern: source } = z
          .object({ pattern: z.string() })
          .parse(rule?.[key]);
        return new RegExp(source, "u");
      };
      const allowed = pattern("regexp");
      const forbidden = pattern("prohibitRegexp");
      const valid = (value: string) =>
        allowed.test(value) && !forbidden.test(value);
      for (const path of ["/", "/guides/été", "/v1.0/product"]) {
        expect(valid(path)).toBeTruthy();
      }
      for (const path of [
        "",
        "home",
        "//host",
        "/a/",
        "/a//b",
        "/a/../b",
        "/a?b",
        "/a#b",
        "/a%2Fb",
        "/a\\b",
        "/api/draft",
        "/a\tb",
      ]) {
        expect(valid(path)).toBeFalsy();
      }
    }
  });

  it("upgrades a space with existing path rules without replacing editor constraints", async () => {
    const { resources, writes } = mockEnvironment();
    const directory = mkdtempSync(path.join(tmpdir(), "cf-baseline-"));
    try {
      cpSync(
        new URL(`../migrations/scripts/${baseline}.ts`, import.meta.url),
        path.join(directory, `${baseline}.ts`)
      );
      await ensureModel(client, locale, directory);
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
    const key = "/content_types/article";
    const article = resources.get(key);
    if (!article) {
      throw new Error("Missing article type");
    }
    const { fields } = definition.parse(article);
    const size = { size: { max: 120 } };
    const edit = (validations: object[]) =>
      resources.set(key, {
        ...article,
        fields: fields.map((field) =>
          field.id === "path" ? { ...field, validations } : field
        ),
      });
    writes.length = 0;
    edit([size, { regexp: { pattern: "^/news/" } }]);
    await expect(ensureModel(client, locale)).rejects.toThrow("article.path");
    expect(writes).toEqual([]);
    edit([size]);
    await ensureModel(client, locale);
    const updated = definition
      .parse(resources.get(key))
      .fields.find((field) => field.id === "path");
    expect(updated?.validations).toEqual(
      expect.arrayContaining([size, { unique: true }])
    );
    expect(writes).not.toContain(navigation);
  });

  it("records each migration after activation and skips a completed install", async () => {
    const { resources, writes } = mockEnvironment();
    const applied = await ensureModel(client, locale);
    const count = writes.length;
    expect(writes.at(-1)).toBe(pathReceipt);
    expect(resources.get(receipt)?.sys.publishedVersion).toBeUndefined();
    await expect(migrationStatus(client, locale)).resolves.toMatchObject({
      current: applied.at(-1),
      ledger: "ready",
      pending: [],
    });
    await ensureModel(client, locale);
    expect(writes).toHaveLength(count);
  });

  it("adopts an already provisioned space without editing any editorial types", async () => {
    const { resources, writes } = mockEnvironment();
    await ensureModel(client, locale);
    for (const key of resources.keys()) {
      if (
        key.startsWith("/entries/schema-") ||
        key === "/content_types/schemaMigration"
      ) {
        resources.delete(key);
      }
    }
    writes.length = 0;
    await ensureModel(client, locale);
    expect(writes).toEqual([
      "/content_types/schemaMigration",
      "/content_types/schemaMigration/published",
      receipt,
      pathReceipt,
    ]);
  });

  it("resumes a partial installation without rewriting completed types", async () => {
    const { api, writes } = mockEnvironment();
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      if (url.endsWith(navigation)) {
        return new Response(null, { status: 409 });
      }
      return api(url, init);
    });
    await expect(ensureModel(client, locale)).rejects.toThrow("HTTP 409");
    vi.stubGlobal("fetch", api);
    const status = await migrationStatus(client, locale);
    expect(status.current).toBeNull();
    const completed = "/content_types/hero";
    expect(writes).toContain(completed);
    writes.length = 0;
    await expect(ensureModel(client, locale)).resolves.toEqual(status.pending);
    expect(writes).not.toContain(completed);
  });

  it("recovers when the fields were activated but their receipt was lost", async () => {
    const { api, writes } = mockEnvironment();
    vi.stubGlobal("fetch", (url: string, init: RequestInit) =>
      url.endsWith(pathReceipt)
        ? new Response(null, { status: 503 })
        : api(url, init)
    );
    await expect(ensureModel(client, locale)).rejects.toThrow("HTTP 503");
    vi.stubGlobal("fetch", api);
    writes.length = 0;
    await ensureModel(client, locale);
    expect(writes).toEqual([pathReceipt]);
  });

  it.each([
    [
      "hero.image",
      'migration.editContentType("hero").editField("image").linkType("Entry")',
    ],
    [
      "landingPage.components",
      'migration.editContentType("landingPage").editField("components").items({ type: "Symbol" })',
    ],
    [
      "landingPage.components",
      'migration.editContentType("landingPage").editField("components").items({ type: "Link", linkType: "Asset" })',
    ],
    [
      "landingPage.components",
      'migration.editContentType("landingPage").editField("components").items({ type: "Link", linkType: "Entry", validations: [{ linkContentType: ["hero"] }] })',
    ],
    [
      "hero.tagline",
      'migration.editContentType("hero").deleteField("tagline")',
    ],
    [
      "hero.tagline",
      'migration.editContentType("hero").editField("tagline").disabled(true)',
    ],
    [
      "hero.tagline",
      'migration.editContentType("hero").editField("tagline").omitted(true)',
    ],
    [
      "hero.tagline",
      'migration.editContentType("hero").editField("tagline").localized(false)',
    ],
  ])(
    "rejects incompatible changes to %s before any writes (%#)",
    async (field, change) => {
      const { writes } = mockEnvironment();
      const directory = mkdtempSync(path.join(tmpdir(), "cf-scripts-"));
      try {
        cpSync(new URL("../migrations/scripts/", import.meta.url), directory, {
          recursive: true,
        });
        writeFileSync(
          path.join(directory, "2099-01-01-000000-unsafe.ts"),
          `export const up = (migration) => { ${change}; };`
        );
        await expect(planModel(client, locale, directory)).rejects.toThrow(
          `Incompatible change to ${field}`
        );
        await expect(ensureModel(client, locale, directory)).rejects.toThrow(
          `Incompatible change to ${field}`
        );
        expect(writes).toEqual([]);
      } finally {
        rmSync(directory, { force: true, recursive: true });
      }
    }
  );

  it("allows changing labels and widening the allowed linked types", async () => {
    const { resources } = mockEnvironment();
    await ensureModel(client, locale);
    const directory = mkdtempSync(path.join(tmpdir(), "cf-scripts-"));
    try {
      cpSync(new URL("../migrations/scripts/", import.meta.url), directory, {
        recursive: true,
      });
      writeFileSync(
        path.join(directory, "2099-01-01-000000-extend-components.ts"),
        `export const up = (migration) => {
          migration.editContentType("landingPage").editField("components")
            .name("Page components")
            .items({ type: "Link", linkType: "Entry",
              validations: [{ linkContentType: ${JSON.stringify([...blockTypes, "article"])} }] });
        };`
      );
      await expect(ensureModel(client, locale, directory)).resolves.toEqual([
        "2099-01-01-000000-extend-components",
      ]);
      expect(
        resources.get("/content_types/landingPage")?.fields
      ).toContainEqual(
        expect.objectContaining({ id: "components", name: "Page components" })
      );
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });

  it("blocks changed migration history before writes", async () => {
    const { resources, writes } = mockEnvironment();
    await ensureModel(client, locale);
    const record = resources.get(receipt);
    if (!record) {
      throw new Error("Expected a recorded migration");
    }
    resources.set(receipt, {
      ...record,
      fields: {
        appliedAt: { [locale]: new Date().toISOString() },
        checksum: { [locale]: "f".repeat(64) },
        migrationKey: { [locale]: baseline },
      },
    });
    writes.length = 0;
    await expect(ensureModel(client, locale)).rejects.toThrow(
      "Migration history differs"
    );
    expect(writes).toEqual([]);
  });

  it("lists pending scripts without loading them and validates the full plan before the first write", async () => {
    const { writes } = mockEnvironment();
    const directory = mkdtempSync(path.join(tmpdir(), "cf-scripts-"));
    try {
      writeFileSync(
        path.join(directory, "2026-04-01-120000-test.ts"),
        'throw new Error("script evaluated");'
      );
      const status = await migrationStatus(client, locale, directory);
      expect(status.pending).toEqual(["2026-04-01-120000-test"]);
      await expect(ensureModel(client, locale, directory)).rejects.toThrow(
        "script evaluated"
      );
      expect(writes).toEqual([]);
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });

  it("generates UTC filenames and rejects duplicate timestamps and invalid names", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "cf-scripts-"));
    try {
      const date = new Date("2026-04-01T12:00:00Z");
      await expect(createScript("add-title", directory, date)).resolves.toBe(
        path.join(directory, "2026-04-01-120000-add-title.ts")
      );
      await expect(createScript("../escape", directory, date)).rejects.toThrow(
        "kebab-case"
      );
      await expect(createScript("another", directory, date)).rejects.toThrow(
        "timestamp"
      );
      writeFileSync(path.join(directory, "2026-04-01-120000-another.ts"), "");
      await expect(discover(directory)).rejects.toThrow("unique");
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });
});
