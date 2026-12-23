import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { TestConsole } from "effect/testing";

import { promptProviders, promptRecipes } from "../src/selection-prompts.ts";
import type { RegistryCatalog } from "../src/shadcn.ts";
import { shopCatalog as registry } from "./fixtures/shop-catalog.ts";
import { keyboard as terminalKeyboard } from "./fixtures/terminal.ts";

const keyboard = (...answers: Parameters<typeof terminalKeyboard>) =>
  terminalKeyboard(...answers).pipe(Layer.provideMerge(NodeServices.layer));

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
      meta: {
        nextHydra: {
          id: "example/gift",
          kind: "add-on",
          compatibility: { requiresCapabilities: ["wrapping"] },
        },
      },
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
              choices: [
                { value: "paper", title: "Paper", recipe: "paper" },
                { value: "box", title: "Box", recipe: "box" },
              ],
            },
          ],
        },
      },
    },
    ...["paper", "box"].map((name) => ({
      name,
      type: "registry:item" as const,
      meta: {
        nextHydra: {
          id: `example/${name}`,
          kind: "recipe",
          compatibility: { provides: ["wrapping"] },
        },
      },
    })),
  ],
};

it.effect(
  "offers a sign-in opt-out only when the selected services allow it",
  () =>
    Effect.gen(function* () {
      const catalog: RegistryCatalog = {
        name: "demo",
        homepage: "",
        items: [
          { name: "app-web", type: "registry:item" },
          {
            name: "account",
            type: "registry:item",
            meta: {
              nextHydra: {
                kind: "provider",
                slot: "auth",
                id: "demo/auth/account",
                binding: { specifier: "workspace:@demo/account@*" },
              },
            },
          },
          {
            name: "members",
            type: "registry:item",
            registryDependencies: ["private-pages"],
            meta: {
              nextHydra: {
                kind: "provider",
                slot: "cms",
                id: "demo/cms/members",
                binding: { specifier: "workspace:@demo/members@*" },
              },
            },
          },
          {
            name: "private-pages",
            type: "registry:item",
            meta: {
              nextHydra: {
                kind: "recipe",
                id: "demo/recipe/private-pages",
                providerSlots: { auth: "required" },
              },
            },
          },
        ],
      };
      const recovery = (providers: { cms?: string }) =>
        promptProviders(
          catalog,
          providers,
          providers.cms ? ["commerce"] : ["cms", "commerce"],
          false
        ).pipe(Effect.flip);
      const optional = yield* recovery({});
      const required = yield* recovery({ cms: "members" });
      expect(optional).toMatchObject({
        code: "PROVIDER_SLOT_UNANSWERED",
        recovery: ["Choose --auth account or --without auth."],
      });
      expect(required).toMatchObject({
        code: "PROVIDER_SLOT_UNANSWERED",
        recovery: ["Choose --auth account."],
      });
    }).pipe(Effect.provide([keyboard([]), TestConsole.layer]))
);

describe("Effect recipe prompts", () => {
  it.effect("offers compatible add-ons and skips already selected ones", () => {
    const frames: string[] = [];
    return Effect.gen(function* () {
      const catalog: RegistryCatalog = {
        name: "demo",
        homepage: "",
        items: [
          { name: "app-web", type: "registry:item" },
          ...["Charts", "Exports", "Archive"].map((title) => ({
            title,
            name: title.toLowerCase(),
            type: "registry:item" as const,
            meta: {
              nextHydra: {
                id: `demo/add-on/${title.toLowerCase()}`,
                kind: "add-on",
                ...(title === "Archive" && {
                  compatibility: { conflicts: ["demo/add-on/charts"] },
                }),
              },
            },
          })),
        ],
      };
      const selection = yield* promptRecipes(
        catalog,
        { providers: {}, addOns: ["charts"], recipes: {} },
        true
      );
      const output = frames.join("\n");
      expect(output).toContain("Exports");
      expect(output).not.toMatch(/Charts|Archive/u);
      expect(selection.addOns).toEqual(["charts"]);
    }).pipe(
      Effect.provide([keyboard([["return"]], frames), TestConsole.layer])
    );
  });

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
    "offers an add-on and lets the user choose its capability supplier",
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
          recipes: { "gift.style": ["box"] },
        });
      }).pipe(
        Effect.provide([
          keyboard([
            ["space", "return"],
            ["down", "return"],
          ]),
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
          keyboard([["down", "return"], ["return"]]),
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
          keyboard([["return"], ["down", "return"], ["return"]]),
          TestConsole.layer,
        ])
      )
  );

  it.effect(
    "offers choices that supply the required capabilities together",
    () =>
      Effect.gen(function* () {
        const permissions = ["read", "write"];
        const source: RegistryCatalog = {
          homepage: "",
          name: "example",
          items: [
            { name: "app-web", type: "registry:item" },
            {
              name: "reports",
              type: "registry:item",
              meta: {
                nextHydra: {
                  id: "example/add-on/reports",
                  kind: "add-on",
                  compatibility: { requiresCapabilities: permissions },
                  recipeGroups: [
                    {
                      id: "permissions",
                      title: "Permissions",
                      order: 1,
                      min: 2,
                      max: 2,
                      choices: permissions.map((value) => ({
                        value,
                        title: value,
                        recipe: value,
                      })),
                    },
                  ],
                },
              },
            },
            ...permissions.map((name) => ({
              name,
              type: "registry:item" as const,
              meta: {
                nextHydra: {
                  id: `example/recipe/${name}`,
                  kind: "recipe",
                  compatibility: { provides: [name] },
                },
              },
            })),
          ],
        };
        const result = yield* promptRecipes(
          source,
          { providers: {}, addOns: [] },
          true
        );
        expect(result.recipes).toEqual({ permissions: ["read", "write"] });
      }).pipe(
        Effect.provide([
          keyboard([
            ["space", "return"],
            ["space", "return"],
          ]),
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
