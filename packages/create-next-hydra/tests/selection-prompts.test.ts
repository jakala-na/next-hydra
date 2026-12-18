import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Option, Queue, Terminal } from "effect";
import { TestConsole } from "effect/testing";
import { loadRegistry } from "shadcn/registry";

import { promptProviders, promptRecipes } from "../src/selection-prompts.ts";
import type { RegistryCatalog } from "../src/shadcn.ts";

const registry = (purchasingMax = 1): RegistryCatalog => ({
  homepage: "",
  items: [
    { name: "app-web", type: "registry:item" },
    {
      name: "shop",
      type: "registry:item",
      meta: {
        nextHydra: {
          id: "example/shop",
          kind: "provider",
          slot: "commerce",
          binding: { specifier: "workspace:@example/shop@*" },
          recipeGroups: [
            {
              id: "buying",
              title: "Who can buy?",
              order: 1,
              min: 1,
              max: purchasingMax,
              choices: [
                { value: "consumers", title: "Consumers", recipe: "consumers" },
                { value: "companies", title: "Companies", recipe: "companies" },
              ],
            },
            {
              id: "checkout",
              title: "Checkout",
              order: 2,
              min: 1,
              max: 1,
              autoSelectSingle: true,
              choices: [
                { value: "custom", title: "Custom checkout", recipe: "custom" },
                {
                  value: "hosted",
                  title: "Hosted checkout",
                  recipe: "hosted",
                  description: "Consumers only",
                },
              ],
            },
          ],
        },
      },
    },
    ...["consumers", "companies", "custom"].map((name) => ({
      name,
      type: "registry:item" as const,
      meta: { nextHydra: { id: `example/${name}`, kind: "recipe" } },
    })),
    {
      name: "hosted",
      type: "registry:item",
      meta: {
        nextHydra: {
          id: "example/hosted",
          kind: "recipe",
          compatibility: { requires: ["example/consumers"] },
        },
      },
    },
    {
      name: "reports",
      type: "registry:item",
      title: "Reports",
      meta: { nextHydra: { id: "example/reports", kind: "add-on" } },
    },
  ],
  name: "prompts",
});

const keyboard = (
  answers: readonly (readonly string[])[],
  frames?: string[]
) => {
  const remaining = [...answers];
  return Layer.succeed(
    Terminal.Terminal,
    Terminal.make({
      columns: Effect.succeed(100),
      display: (text) =>
        Effect.sync(() => {
          frames?.push(text);
        }),
      readInput: Effect.gen(function* () {
        const queue = yield* Effect.acquireRelease(
          Queue.unbounded<Terminal.UserInput>(),
          Queue.shutdown
        );
        const answer = remaining.shift();
        if (answer === undefined) {
          return yield* Effect.die("Unexpected extra prompt");
        }
        yield* Queue.offerAll(
          queue,
          answer.map((name) => ({
            input: Option.none(),
            key: { name, ctrl: false, meta: false, shift: false },
          }))
        );
        return Queue.asDequeue(queue);
      }),
      readLine: Effect.die("Prompts must use keyboard input"),
      rows: Effect.succeed(30),
    })
  ).pipe(Layer.provideMerge(NodeServices.layer));
};

const initial = { addOns: [], providers: { commerce: "shop" }, recipes: {} };

const addOnWithChoices: RegistryCatalog = {
  homepage: "",
  name: "optional-choices",
  items: [
    { name: "app-web", type: "registry:item" },
    {
      name: "gift",
      title: "Gift wrapping",
      type: "registry:item",
      registryDependencies: ["gift-package"],
      meta: { nextHydra: { id: "example/gift", kind: "add-on" } },
    },
    {
      name: "gift-package",
      type: "registry:item",
      meta: {
        nextHydra: {
          id: "example/gift-package",
          kind: "package",
          recipeGroups: [
            {
              id: "gift.style",
              title: "Wrapping style",
              order: 10,
              min: 1,
              max: 1,
              choices: [{ value: "paper", title: "Paper", recipe: "paper" }],
            },
          ],
        },
      },
    },
    {
      name: "paper",
      type: "registry:item",
      meta: { nextHydra: { id: "example/paper", kind: "recipe" } },
    },
  ],
};

it.effect(
  "offers a sign-in opt-out only when the selected services allow it",
  () =>
    Effect.gen(function* () {
      const catalog = yield* Effect.promise(
        async () =>
          await loadRegistry({
            cwd: fileURLToPath(new URL("../../../", import.meta.url)),
            registryFile: "registry.json",
          })
      );
      const site = yield* promptProviders(
        catalog,
        { cms: "drupal" },
        ["commerce"],
        false
      ).pipe(Effect.flip);
      const store = yield* promptProviders(
        catalog,
        { cms: "drupal", commerce: "shopify" },
        [],
        false
      ).pipe(Effect.flip);
      expect(site).toMatchObject({
        code: "PROVIDER_SLOT_UNANSWERED",
        recovery: ["Choose --auth clerk, --auth workos, or --without auth."],
      });
      expect(store).toMatchObject({
        code: "PROVIDER_SLOT_UNANSWERED",
        recovery: ["Choose --auth clerk or --auth workos."],
      });
    }).pipe(Effect.provide([keyboard([]), TestConsole.layer]))
);

describe("Effect recipe prompts", () => {
  for (const commerce of ["shopify", "commercetools"]) {
    for (const purchasing of ["b2c", "b2b"]) {
      it.effect(
        `omits bundled registration and the legacy navigation filter from ${commerce} ${purchasing} prompts`,
        () => {
          const frames: string[] = [];
          return Effect.gen(function* () {
            const catalog = yield* Effect.promise(
              async () =>
                await loadRegistry({
                  cwd: fileURLToPath(new URL("../../../", import.meta.url)),
                  registryFile: "registry.json",
                })
            );
            const recipes = {
              "commerce.purchasing": [purchasing],
              "commerce.checkout": [
                commerce === "commercetools" && purchasing === "b2b"
                  ? "custom"
                  : "hosted",
              ],
              ...(purchasing === "b2b"
                ? { "administration.host": ["admin"] }
                : {}),
            };
            yield* promptRecipes(
              catalog,
              {
                addOns: [],
                providers: { auth: "clerk", cms: "contentstack", commerce },
                recipes,
              },
              true
            );
            const output = frames.join("\n");
            expect(output).toContain("Storefront API");
            expect(output).not.toContain("Navigation search");
            expect(output).not.toContain("CMS navigation filter");
            expect(output).not.toMatch(/company registration/iu);
          }).pipe(
            Effect.provide([keyboard([["return"]], frames), TestConsole.layer])
          );
        }
      );
    }
  }

  it.effect("does not ask an unselected Add-on's required groups", () =>
    Effect.gen(function* () {
      const selection = yield* promptRecipes(
        addOnWithChoices,
        {
          addOns: [],
          providers: {},
          recipes: {},
        },
        true
      );
      expect(selection).toEqual({ addOns: [], providers: {}, recipes: {} });
    }).pipe(Effect.provide([keyboard([["return"]]), TestConsole.layer]))
  );

  it.effect(
    "offers an Add-on before asking the required groups it introduces",
    () =>
      Effect.gen(function* () {
        const selection = yield* promptRecipes(
          addOnWithChoices,
          {
            addOns: [],
            providers: {},
            recipes: {},
          },
          true
        );
        expect(selection).toEqual({
          addOns: ["example/gift"],
          providers: {},
          recipes: { "gift.style": ["paper"] },
        });
      }).pipe(
        Effect.provide([
          keyboard([["space", "return"], ["return"]]),
          TestConsole.layer,
        ])
      )
  );

  it.effect(
    "selects exactly one buying context and discloses its only compatible checkout",
    () =>
      Effect.gen(function* () {
        const selection = yield* promptRecipes(registry(), initial, true);
        expect(selection.recipes).toEqual({
          buying: ["companies"],
          checkout: ["custom"],
        });
        expect((yield* TestConsole.logLines).join("\n")).toContain(
          "Selected Custom checkout (required)."
        );
      }).pipe(
        Effect.provide([
          keyboard([["down", "return"], ["return"]]).pipe(
            Layer.provideMerge(NodeServices.layer)
          ),
          TestConsole.layer,
        ])
      )
  );

  it.effect(
    "offers both checkout implementations for consumers and keeps optional capabilities optional",
    () =>
      Effect.gen(function* () {
        const selection = yield* promptRecipes(registry(), initial, true);
        expect({
          addOns: selection.addOns,
          recipes: selection.recipes,
        }).toEqual({
          addOns: [],
          recipes: { buying: ["consumers"], checkout: ["hosted"] },
        });
      }).pipe(
        Effect.provide([
          keyboard([["return"], ["down", "return"], ["return"]]).pipe(
            Layer.provideMerge(NodeServices.layer)
          ),
          TestConsole.layer,
        ])
      )
  );

  it.effect(
    "requires at least one checkbox selection when a group permits both contexts",
    () =>
      Effect.gen(function* () {
        const selection = yield* promptRecipes(registry(2), initial, true);
        expect(selection.recipes).toEqual({
          buying: ["consumers", "companies"],
          checkout: ["custom"],
        });
      }).pipe(
        Effect.provide([
          keyboard([["return", "space", "return"], ["return"], ["return"]]),
          TestConsole.layer,
        ])
      )
  );

  it.effect(
    "does not silently select a buying context in noninteractive mode",
    () =>
      Effect.gen(function* () {
        const error = yield* promptRecipes(registry(), initial, false).pipe(
          Effect.flip
        );
        expect(error.message).toContain("--recipe buying=<choice>");
      }).pipe(Effect.provide([keyboard([]), TestConsole.layer]))
  );
});
