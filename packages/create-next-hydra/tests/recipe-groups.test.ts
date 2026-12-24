import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import type { RecipeSelections } from "../src/recipe-groups.ts";
import { selectRegistryItems } from "../src/selection.ts";
import type { RegistryCatalog } from "../src/shadcn.ts";

const registry: RegistryCatalog = {
  homepage: "",
  items: [
    { name: "app-web", type: "registry:item" },
    {
      meta: {
        nextHydra: {
          binding: { specifier: "workspace:@example/shop@*" },
          id: "example/commerce/shop",
          kind: "provider",
          recipeGroups: [
            {
              id: "commerce.purchasing",
              title: "Who can buy?",
              order: 10,
              min: 1,
              max: 1,
              choices: [
                { value: "b2c", title: "Consumers", recipe: "consumers" },
                { value: "b2b", title: "Companies", recipe: "companies" },
              ],
            },
          ],
          slot: "commerce",
        },
      },
      name: "shop",
      type: "registry:item",
    },
    {
      meta: { nextHydra: { id: "example/consumers", kind: "recipe" } },
      name: "consumers",
      type: "registry:item",
    },
    {
      meta: { nextHydra: { id: "example/companies", kind: "recipe" } },
      name: "companies",
      type: "registry:item",
    },
  ],
  name: "recipe-choices",
};

const fixtureAddOn = (name: string, registryDependencies: string[] = []) => ({
  name,
  type: "registry:item" as const,
  registryDependencies,
  meta: { nextHydra: { id: `example/add-on/${name}`, kind: "add-on" } },
});

describe("Required recipe groups", () => {
  it.effect(
    "resolves transitive exclusions independently of add-on order",
    () =>
      Effect.gen(function* () {
        const host = {
          name: "host",
          type: "registry:item" as const,
          meta: {
            nextHydra: {
              id: "example/add-on/host",
              kind: "add-on",
              conditionalDependencies: [
                {
                  providers: ["commerce"],
                  excludeAddOns: ["example/add-on/child"],
                  items: ["default"],
                },
              ],
            },
          },
        };
        const fallback = {
          name: "default",
          type: "registry:item" as const,
          meta: {
            nextHydra: {
              id: "example/recipe/default",
              kind: "recipe",
              recipeGroups: [
                {
                  id: "reports.storage",
                  title: "Storage",
                  min: 1,
                  max: 1,
                  order: 20,
                  choices: [{ value: "file", title: "File", recipe: "file" }],
                },
              ],
            },
          },
        };
        const select = (addOns: string[], dependencies: string[] = []) =>
          selectRegistryItems(
            {
              ...registry,
              items: [
                ...registry.items,
                host,
                fixtureAddOn("bundle", ["child"]),
                fixtureAddOn("child"),
                { ...fallback, registryDependencies: dependencies },
              ],
            },
            {
              addOns,
              providers: { commerce: "shop" },
              recipes: { "commerce.purchasing": ["b2c"] },
            }
          );
        for (const inputs of [
          ["host", "bundle"],
          ["bundle", "host"],
        ]) {
          const result = yield* select(inputs);
          expect(result.recipeGroups.map((group) => group.id)).toEqual([
            "commerce.purchasing",
          ]);
          expect(result.selectedItems.map((item) => item.name)).toContain(
            "child"
          );
        }
        expect(yield* select(["host"]).pipe(Effect.flip)).toMatchObject({
          code: "RECIPE_CARDINALITY",
          details: { group: "reports.storage" },
        });
        expect(
          (yield* select(["host"], ["child"]).pipe(Effect.flip)).message
        ).toContain("do not converge");
      })
  );

  it.effect(
    "requires a single implementation of each capability declared by an add-on",
    () =>
      Effect.gen(function* () {
        const source: RegistryCatalog = {
          ...registry,
          items: [
            ...registry.items,
            {
              meta: {
                nextHydra: {
                  compatibility: {
                    requiresCapabilities: ["example/reporting"],
                  },
                  conditionalDependencies: [
                    {
                      providers: ["commerce"],
                      recipeChoices: { "commerce.purchasing": "b2b" },
                      items: ["reporting"],
                    },
                  ],
                  id: "recipe-choices/add-on/reports",
                  kind: "add-on",
                },
              },
              name: "reports",
              type: "registry:item",
            },
            {
              meta: {
                nextHydra: {
                  compatibility: { provides: ["example/reporting"] },
                  id: "example/recipe/reporting",
                  kind: "recipe",
                },
              },
              name: "reporting",
              type: "registry:item",
            },
            {
              meta: {
                nextHydra: {
                  compatibility: { provides: ["example/reporting"] },
                  id: "example/add-on/extra",
                  kind: "add-on",
                },
              },
              name: "extra",
              type: "registry:item",
            },
          ],
        };
        const select = (buyer: string, addOns = ["reports"]) =>
          selectRegistryItems(source, {
            addOns,
            providers: { commerce: "shop" },
            recipes: { "commerce.purchasing": [buyer] },
          });
        expect(
          (yield* select("b2b")).selectedItems.map((i) => i.name)
        ).toContain("reporting");
        expect(yield* select("b2c").pipe(Effect.flip)).toMatchObject({
          missing: ["example/reporting"],
        });
        const collision = yield* select("b2b", ["reports", "extra"]).pipe(
          Effect.flip
        );
        expect(
          collision._tag === "IncompatibleSelection" && collision.conflicts
        ).toEqual(
          expect.arrayContaining([
            "example/recipe/reporting",
            "example/add-on/extra",
          ])
        );
      })
  );

  it.effect(
    "expands an explicit recipe choice without selecting its alternative",
    () =>
      Effect.gen(function* () {
        const result = yield* selectRegistryItems(registry, {
          addOns: [],
          providers: { commerce: "shop" },
          recipes: { "commerce.purchasing": ["b2c"] },
        });
        expect(new Set(result.selectedItems.map((item) => item.name))).toEqual(
          new Set(["app-web", "consumers", "shop"])
        );
      })
  );
});

const invalidRecipes: readonly RecipeSelections[] = [
  {},
  { "commerce.purchasing": [] },
  { "commerce.purchasing": ["b2b", "b2c"] },
  { "commerce.purchasing": ["b2c", "b2c"] },
  { "commerce.purchasing": ["wholesale"] },
  { "unknown.group": ["b2c"] },
];
for (const recipes of invalidRecipes) {
  it.effect(`rejects invalid explicit choices ${JSON.stringify(recipes)}`, () =>
    Effect.gen(function* () {
      const error = yield* selectRegistryItems(registry, {
        addOns: [],
        providers: { commerce: "shop" },
        recipes,
      }).pipe(Effect.flip);
      expect(error._tag).toBe("InvalidComposition");
    })
  );
}
