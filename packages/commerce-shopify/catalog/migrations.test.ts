import { describe, expect, it } from "@effect/vitest";
import { decodeCatalog, validateCatalog } from "@repo/commerce-core/catalog";
import type { CatalogSources } from "@repo/commerce-core/catalog/files";
import { loadCatalog } from "@repo/commerce-core/catalog/files";
import { Effect } from "effect";
import { DestinationError, MigrationExecution } from "migrate-sdk";
import { InMemoryMigrationStore } from "migrate-sdk/stores/in-memory";

import type { CatalogDestination } from "./destination";
import { makeCatalogRegistry } from "./migrations";

const fixture = (catalogs?: CatalogSources) => {
  let currentCatalogs = catalogs;
  const operations: string[] = [];
  const remote = new Map<string, string>();
  let rejectOnce: string | undefined;
  const destination: CatalogDestination = {
    completeProduct: (name, product, id, collection, relatedIds, categoryIds) =>
      Effect.sync(() => {
        expect(id).toBe(remote.get(product.key));
        expect(collection).toBe(`${name}-collection`);
        expect(relatedIds).toEqual(
          product.relatedProductKeys.map((key) => remote.get(key))
        );
        expect(categoryIds).toEqual(
          product.categoryKeys.map((key) => `${name}:${key}`)
        );
        operations.push(`publish:${product.key}`);
        return undefined;
      }),
    ensureCollection: (name) =>
      Effect.sync(() => {
        operations.push(`${name}:collection`);
        return `${name}-collection`;
      }),
    ensureDefinitions: () =>
      Effect.sync(() => {
        operations.push("definitions");
        return undefined;
      }),
    upsertCategory: (name, category) =>
      Effect.sync(() => {
        operations.push(`category:${category.key}`);
        return `${name}:${category.key}`;
      }),
    upsertProduct: (name, product) =>
      Effect.suspend(() => {
        operations.push(`${name}:${product.key}`);
        const id =
          remote.get(product.key) ?? `gid://shopify/Product/${remote.size + 1}`;
        remote.set(product.key, id);
        if (rejectOnce === product.key) {
          rejectOnce = undefined;
          return new DestinationError({
            message: "Simulated response loss after creation",
          });
        }
        return Effect.succeed(id);
      }),
  };
  const store = InMemoryMigrationStore.layer();
  const run = (group: string) =>
    Effect.gen(function* () {
      const registry = makeCatalogRegistry({
        catalogs: currentCatalogs,
        destination,
        store,
      });
      const execution = MigrationExecution.make({ registry });
      const start = yield* execution.run({ group, withDependencies: true });
      if (start.kind === "completed") {
        return start.summary;
      }
      if (start.handle === undefined) {
        return yield* Effect.die("Local execution detached");
      }
      const result = yield* start.handle.wait;
      if (result.kind !== "finished") {
        return yield* Effect.die("Execution did not finish");
      }
      return result.summary;
    });
  return {
    operations,
    rejectNext: (key: string) => {
      rejectOnce = key;
    },
    remote,
    run,
    setCatalogs: (nextCatalogs: CatalogSources) => {
      currentCatalogs = nextCatalogs;
    },
  };
};

describe("catalog migrations through Migrate SDK", () => {
  it.effect(
    "reprocesses unchanged products when the catalog adds a language for model labels",
    () =>
      Effect.gen(function* () {
        const catalog = loadCatalog("b2b");
        const untranslated = decodeCatalog({
          ...catalog,
          categories: catalog.categories.map((category) => ({
            ...category,
            translations: {},
          })),
          products: catalog.products.map((product) => ({
            ...product,
            translations: {},
          })),
        });
        const state = fixture({ equipment: untranslated });
        yield* state.run("equipment");
        const [category] = catalog.categories;
        if (category === undefined) {
          return yield* Effect.die("Missing category");
        }
        state.setCatalogs({
          equipment: {
            ...untranslated,
            categories: [category, ...untranslated.categories.slice(1)],
          },
        });
        yield* state.run("equipment");
        expect(state.remote.size).toBe(4);
        for (const product of catalog.products) {
          expect(
            state.operations.filter(
              (operation) => operation === `publish:${product.key}`
            )
          ).toHaveLength(2);
        }
        const completed = [...state.operations];
        yield* state.run("equipment");
        expect(state.operations).toEqual(completed);
      })
  );

  it.effect(
    "imports an explicitly supplied catalog under its own persistent group name",
    () =>
      Effect.gen(function* () {
        const state = fixture({ gifts: loadCatalog("b2c") });
        yield* state.run("gifts");
        expect(state.remote.size).toBe(4);
        expect(
          state.operations.some((operation) => operation.startsWith("gifts:"))
        ).toBeTruthy();
        const completed = [...state.operations];
        yield* state.run("gifts");
        expect(state.operations).toEqual(completed);
      })
  );

  for (const group of ["b2b", "b2c"] as const) {
    it.effect(
      `imports only ${group}, resolves references, and skips unchanged records on rerun`,
      () =>
        Effect.gen(function* () {
          const state = fixture();
          yield* state.run(group);
          expect(state.operations[0]).toBe("definitions");
          expect(state.remote.size).toBe(4);
          expect(
            state.operations.filter((operation) =>
              operation.startsWith("publish:")
            )
          ).toHaveLength(4);
          const first = [...state.operations];
          yield* state.run(group);
          expect(state.operations).toEqual(first);
        })
    );
  }
  it.effect(
    "retries an ambiguous product creation without duplicating products and completes pending publication",
    () =>
      Effect.gen(function* () {
        const state = fixture();
        state.rejectNext("outdoor-trail-jacket");
        yield* state.run("b2c");
        expect(state.operations).not.toContain("publish:outdoor-trail-jacket");
        yield* state.run("b2c");
        expect(state.remote.size).toBe(4);
        expect(state.operations).toContain("publish:outdoor-trail-jacket");
        expect(
          state.operations.filter((item) => item === "b2c:outdoor-trail-jacket")
        ).toHaveLength(2);
      })
  );

  it("validates missing references and duplicate SKUs before destination execution", () => {
    const { products } = loadCatalog("b2c");
    const [first] = products;
    if (first === undefined) {
      throw new Error("Fixture is empty");
    }
    expect(() =>
      validateCatalog({
        ...loadCatalog("b2c"),
        products: [{ ...first, relatedProductKeys: ["missing"] }],
      })
    ).toThrow(/Missing related/u);
    expect(() =>
      validateCatalog({
        ...loadCatalog("b2c"),
        products: [first, { ...first, key: "another-product" }],
      })
    ).toThrow(/Duplicate catalog SKU/u);
  });
});
