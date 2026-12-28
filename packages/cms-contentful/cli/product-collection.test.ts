import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  makeJsonMigration,
  ProvisionedResource,
} from "@repo/cli-core/json-migrations";
import { provisionMigrationGroup } from "@repo/cli-core/provision-migrations";
import type { ContentProfile } from "@repo/cms-core";
import { makeContentRegistry } from "@repo/cms-core/migrations";
import { Effect, Redacted, Schema } from "effect";
import { InMemoryMigrationStore } from "migrate-sdk/stores/in-memory";
import { afterEach, describe, expect, it, vi } from "vitest";

import { contentfulModel } from "./content-model";
import { contentfulDestination } from "./destination";
import { managementClient } from "./management";
import {
  mockAppToken,
  mockEnvironment,
  runWith,
  starterContent,
} from "./test-environment";

const starter = starterContent(contentfulModel());
const profile: ContentProfile = {
  ...starter,
  entries: starter.entries.map((entry) =>
    entry.type === "page"
      ? {
          ...entry,
          blocks: [
            {
              categoryKey: "equipment",
              key: "catalog",
              limit: 6,
              title: "Selected equipment",
              type: "product-collection",
            },
          ],
        }
      : entry
  ),
};

describe("Contentful catalog integration", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("features catalog products before the guides without requiring a category import", () => {
    const home = starter.entries.find((entry) => entry.key === "home");
    expect(home).toMatchObject({
      blocks: [
        { type: "hero" },
        { limit: 3, type: "product-collection" },
        { articleKeys: ["maintenance-guide"], type: "featured-articles" },
      ],
    });
    expect(starter.model.blockTypes).toContain("product-collection");
  });

  it("stores the migrated category ID and requested number of products", async () => {
    const { resources } = mockEnvironment();
    const client = managementClient(
      "space",
      "editorial",
      Redacted.make(mockAppToken())
    );
    const destination = contentfulDestination(client, ".");
    await Effect.runPromise(
      Effect.gen(function* () {
        const store = InMemoryMigrationStore.layer();
        const categories = yield* makeJsonMigration({
          destination: {
            entity: ProvisionedResource,
            reference: (resource) => resource,
            write: ({ key }) => Effect.succeed({ id: "native-category", key }),
          },
          group: "catalog",
          id: "categories",
          input: {
            items: [{ key: "equipment" }],
            key: (item) => item.key,
            schema: Schema.Struct({ key: Schema.String }),
          },
          revision: "v1",
          store,
        });
        const registry = yield* makeContentRegistry(
          profile,
          destination,
          store,
          {},
          {
            categories,
            definitions: [categories],
            store,
            target: "catalog",
          }
        );
        yield* provisionMigrationGroup(registry, "cms-content");
      })
    );
    const collection = [...resources.values()].find(
      (item) => item.sys.contentType?.sys.id === "dynamicProductCollection"
    );
    expect(collection?.fields).toMatchObject({
      limit: { "en-US": 6 },
      productCategory: { "en-US": "native-category" },
    });
  });

  it("requires a category source before provisioning writes to the space", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "cf-catalog-"));
    const run = runWith({
      CONTENTFUL_APP_ACCESS_TOKEN: mockAppToken(),
      CONTENTFUL_DELIVERY_TOKEN: "delivery",
      CONTENTFUL_ENVIRONMENT: "editorial",
      CONTENTFUL_PREVIEW_TOKEN: "preview",
      CONTENTFUL_SPACE_ID: "space",
    });
    const { writes } = mockEnvironment();
    try {
      await run("data", "init", "--directory", directory);
      writeFileSync(
        path.join(directory, "entries.json"),
        JSON.stringify(profile.entries)
      );
      await expect(
        run(
          "provision",
          "--directory",
          directory,
          "--output",
          path.join(directory, "web.env"),
          "--yes"
        )
      ).rejects.toThrow("--commerce-directory");
      expect(writes).toEqual([]);
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });
});
