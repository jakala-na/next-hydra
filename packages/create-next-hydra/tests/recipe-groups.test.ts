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

it.effect(
  "selects Shopify B2C and hosted checkout without company or custom checkout packages",
  () =>
    Effect.gen(function* () {
      const { loadRegistry } = yield* Effect.promise(
        async () => await import("shadcn/registry")
      );
      const catalog = yield* Effect.promise(
        async () =>
          await loadRegistry({
            cwd: new URL("../../../", import.meta.url).pathname,
            registryFile: "registry.json",
          })
      );
      const result = yield* selectRegistryItems(catalog, {
        addOns: [],
        providers: { auth: "clerk", cms: "contentstack", commerce: "shopify" },
        recipes: {
          "commerce.checkout": ["hosted"],
          "commerce.purchasing": ["b2c"],
        },
      });
      const names = new Set(result.selectedItems.map((item) => item.name));
      expect({
        admin: names.has("commerce-admin"),
        b2b: names.has("commerce-b2b"),
        b2c: names.has("commerce-b2c"),
        custom: names.has("commerce-checkout"),
        hosted: names.has("commerce-shopify-hosted-checkout"),
      }).toEqual({
        admin: false,
        b2b: false,
        b2c: true,
        custom: false,
        hosted: true,
      });
    })
);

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

for (const selection of [
  {
    b2b: true,
    checkout: "hosted",
    commerce: "shopify",
    context: "b2b",
    custom: false,
  },
  {
    b2b: false,
    checkout: "custom",
    commerce: "commercetools",
    context: "b2c",
    custom: true,
  },
  {
    b2b: true,
    checkout: "custom",
    commerce: "commercetools",
    context: "b2b",
    custom: true,
  },
  {
    b2b: false,
    checkout: "hosted",
    commerce: "commercetools",
    context: "b2c",
    custom: false,
  },
]) {
  it.effect(
    `selects ${selection.commerce} ${selection.context} ${selection.checkout} with registration and Admin only for B2B`,
    () =>
      Effect.gen(function* () {
        const { loadRegistry } = yield* Effect.promise(
          async () => await import("shadcn/registry")
        );
        const catalog = yield* Effect.promise(
          async () =>
            await loadRegistry({
              cwd: new URL("../../../", import.meta.url).pathname,
              registryFile: "registry.json",
            })
        );
        const result = yield* selectRegistryItems(catalog, {
          addOns: [],
          providers: {
            auth: "clerk",
            cms: "contentstack",
            commerce: selection.commerce,
          },
          recipes: {
            "commerce.checkout": [selection.checkout],
            "commerce.purchasing": [selection.context],
          },
        });
        const names = new Set(result.selectedItems.map((item) => item.name));
        expect({
          admin: names.has("commerce-admin"),
          b2b: names.has("commerce-b2b"),
          custom: names.has("commerce-checkout"),
          registration: names.has("commerce-registration-api"),
        }).toEqual({
          admin: selection.b2b,
          b2b: selection.b2b,
          custom: selection.custom,
          registration: selection.b2b,
        });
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
