import { expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { selectRegistryItems } from "../src/selection.ts";
import type { RegistryCatalog } from "../src/shadcn.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";
import { shopCatalog } from "./fixtures/shop-catalog.ts";

const target = "tools/commands.ts";
const shop = shopCatalog();
const catalog: RegistryCatalog = {
  ...shop,
  items: [
    ...shop.items,
    ...["journal", "archive"].map((name) => ({
      name,
      type: "registry:item" as const,
      meta: {
        nextHydra: {
          id: `example/${name}`,
          kind: "provider",
          slot: "cms",
          binding: { specifier: `workspace:@example/${name}@*` },
        },
      },
    })),
    {
      name: "bundle",
      type: "registry:item",
      registryDependencies: ["reports"],
      meta: { nextHydra: { id: "example/bundle", kind: "add-on" } },
    },
    {
      name: "tools",
      type: "registry:item",
      meta: {
        nextHydra: {
          id: "example/tools",
          kind: "add-on",
          conditionalDependencies: [
            {
              providers: ["commerce", "cms"],
              providerIds: ["example/journal"],
              recipeIds: ["example/companies"],
              addOnIds: ["example/reports"],
              items: ["export"],
            },
          ],
        },
      },
    },
    {
      name: "export",
      type: "registry:item",
      meta: {
        nextHydra: {
          id: "example/export",
          kind: "recipe",
          packages: [
            {
              cwd: "tools",
              section: "dependencies",
              name: "@example/export",
              specifier: "workspace:*",
            },
          ],
        },
        composition: {
          slotBindings: [
            {
              target,
              slot: "commands",
              module: "@example/export",
              export: "exportReports",
            },
          ],
        },
      },
    },
  ],
};

const compose = ({
  cms = "journal",
  buying = "companies",
  addOns = ["reports"],
}) =>
  Effect.gen(function* () {
    const selection = yield* selectRegistryItems(catalog, {
      providers: { commerce: "shop", cms },
      recipes: { buying: [buying], checkout: ["custom"] },
      addOns: ["tools", ...addOns],
    });
    const definitions = yield* readTemplateDefinitions(selection.selectedItems);
    const bindings = [...definitions].flatMap(([owner, definition]) =>
      (definition.slotBindings ?? []).map((binding) => ({ ...binding, owner }))
    );
    const output = yield* renderTemplate(
      {
        target,
        source: "commands.template.ts",
        slots: { commands: "members" },
      },
      bindings,
      `/*{% echo imports %}*/
export const commands = [/*{% echo slots.commands %}*/];`
    );
    return { output, requirements: selection.requirements };
  });

it.effect(
  "installs a conditional command once even when its add-on is also bundled",
  () =>
    Effect.gen(function* () {
      for (const addOns of [["reports"], ["bundle"], ["reports", "bundle"]]) {
        const { output, requirements } = yield* compose({ addOns });
        expect(output).toContain(
          'import { exportReports } from "@example/export";'
        );
        expect(output).toContain("export const commands = [exportReports];");
        expect(requirements).toMatchObject([
          { name: "@example/export", target: "tools/package.json" },
        ]);
      }
    })
);

it.effect(
  "omits both the command and its dependency when any condition is unmet",
  () =>
    Effect.gen(function* () {
      for (const change of [
        { cms: "archive" },
        { buying: "consumers" },
        { addOns: [] },
      ]) {
        const { output, requirements } = yield* compose(change);
        expect(output.trim()).toBe("export const commands = [];");
        expect(requirements).toEqual([]);
      }
    })
);
