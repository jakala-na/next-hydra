import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Option, Queue, Terminal } from "effect";
import { TestConsole } from "effect/testing";

import { promptRecipes } from "../src/selection-prompts.ts";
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

const keyboard = (answers: readonly (readonly string[])[]) => {
  const remaining = [...answers];
  return Layer.succeed(
    Terminal.Terminal,
    Terminal.make({
      columns: Effect.succeed(100),
      display: () => Effect.void,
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

describe("Effect recipe prompts", () => {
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
