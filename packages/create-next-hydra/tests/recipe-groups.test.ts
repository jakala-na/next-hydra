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
      name: "shop",
      type: "registry:item",
      meta: {
        nextHydra: {
          id: "example/commerce/shop",
          kind: "provider",
          slot: "commerce",
          binding: { specifier: "workspace:@example/shop@*" },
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
        },
      },
    },
    {
      name: "consumers",
      type: "registry:item",
      meta: { nextHydra: { id: "example/consumers", kind: "recipe" } },
    },
    {
      name: "companies",
      type: "registry:item",
      meta: { nextHydra: { id: "example/companies", kind: "recipe" } },
    },
  ],
  name: "recipe-choices",
};

describe("Required recipe groups", () => {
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

it.effect(
  "resolves explicit recipe choices from a preset and rejects contradictory overrides",
  () =>
    Effect.gen(function* () {
      const catalog: RegistryCatalog = {
        ...registry,
        items: [
          ...registry.items,
          {
            name: "consumer-preset",
            type: "registry:item",
            meta: {
              nextHydra: {
                id: "example/preset/consumer",
                kind: "preset",
                selections: {
                  providers: { commerce: "shop" },
                  recipes: { "commerce.purchasing": ["b2c"] },
                },
              },
            },
          },
        ],
      };
      const selected = yield* selectRegistryItems(catalog, {
        preset: "consumer-preset",
        addOns: [],
      });
      expect(selected.selectedItems.map((item) => item.name)).toContain(
        "consumers"
      );
      const error = yield* selectRegistryItems(catalog, {
        preset: "consumer-preset",
        addOns: [],
        recipes: { "commerce.purchasing": ["b2b"] },
      }).pipe(Effect.flip);
      expect(error.message).toContain("exactly 1");
    })
);
