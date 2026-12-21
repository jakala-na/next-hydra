import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";
import { applyEdits, modify } from "jsonc-parser";

import { acquireRegistry } from "../src/registry.ts";
import { recipeChoiceGroups } from "../src/selection.ts";
import { Workspaces } from "../src/workspaces.ts";
import { memoryWorkspace } from "./fixtures/memory-workspace.ts";

const selection = {
  providers: { cms: "example/cms/editorial" },
  addOns: [],
  recipes: { experience: ["consumer"] },
};

const authoredChoices = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const source = yield* fs.readFileString("/source/registry.json");
  const parsed = yield* Schema.decodeEffect(
    Schema.fromJsonString(
      Schema.Struct({
        items: Schema.Array(Schema.Struct({ name: Schema.String })),
      })
    )
  )(source);
  const app = parsed.items.findIndex((item) => item.name === "app-web");
  yield* fs.writeFileString(
    "/source/registry.json",
    applyEdits(
      source,
      modify(
        source,
        ["items", app, "meta", "nextHydra", "recipeGroups"],
        [
          {
            id: "experience",
            title: "Choose an experience",
            order: 1,
            min: 1,
            max: 1,
            choices: [
              {
                value: "consumer",
                title: "Consumer",
                recipe: "/artifacts/consumer.json",
              },
            ],
          },
        ],
        {}
      )
    )
  );
  yield* fs.makeDirectory("/artifacts");
  yield* fs.writeFileString(
    "/artifacts/consumer.json",
    JSON.stringify({
      name: "consumer",
      type: "registry:item",
      meta: { nextHydra: { id: "example/consumer", kind: "recipe" } },
      files: [
        {
          path: "experience.ts",
          target: "~/apps/web/experience.ts",
          type: "registry:file",
          content: 'export const experience = "consumer";\n',
        },
      ],
    })
  );
});

it.effect(
  "acquires and materializes a recipe declared outside the source registry",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("editorial");
      yield* Effect.gen(function* () {
        yield* authoredChoices;
        const fs = yield* FileSystem.FileSystem;
        const workspace = yield* (yield* Workspaces).fresh({
          name: "shop",
          destination: "/application",
          source: { kind: "working-tree", root: "/source" },
          selection,
        });
        yield* workspace.materialize({ install: "skip" });
        expect(
          yield* fs.readFileString("/application/apps/web/experience.ts")
        ).toBe('export const experience = "consumer";\n');
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "inspects nested external choices before their parent recipe is selected",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("editorial");
      yield* Effect.gen(function* () {
        yield* authoredChoices;
        const fs = yield* FileSystem.FileSystem;
        const consumer = yield* fs.readFileString("/artifacts/consumer.json");
        yield* fs.writeFileString(
          "/artifacts/consumer.json",
          applyEdits(
            consumer,
            modify(
              consumer,
              ["meta", "nextHydra", "recipeGroups"],
              [
                {
                  id: "contact",
                  title: "Customer contact",
                  order: 2,
                  min: 1,
                  max: 1,
                  choices: [
                    {
                      value: "email",
                      title: "Email",
                      recipe: "/artifacts/email.json",
                    },
                  ],
                },
              ],
              {}
            )
          )
        );
        yield* fs.writeFileString(
          "/artifacts/email.json",
          `{
          "name": "email",
          "type": "registry:item",
          "meta": { "nextHydra": { "id": "example/email", "kind": "recipe" } },
          "files": [{ "path": "email.ts", "target": "~/apps/web/email.ts", "type": "registry:file", "content": "export const email = true;" }]
        }`
        );
        const workspaces = yield* Workspaces;
        yield* workspaces.withSource(
          { kind: "working-tree", root: "/source" },
          ({ source, registry }) =>
            Effect.gen(function* () {
              const acquired = yield* acquireRegistry(source.root, {
                inspect: true,
                registry,
                selection: { ...selection, recipes: {} },
              });
              const groups = yield* recipeChoiceGroups(
                acquired.registry,
                selection,
                acquired.references
              );
              expect(
                groups.find(({ id }) => id === "contact")?.choices
              ).toEqual([
                expect.objectContaining({
                  value: "email",
                  disabledReason: undefined,
                }),
              ]);
              const workspace = yield* workspaces.fresh({
                destination: "/application",
                inspection: { acquired, sourceRegistry: registry },
                name: "shop",
                selection: {
                  ...selection,
                  recipes: { ...selection.recipes, contact: ["email"] },
                },
                source: { kind: "working-tree", root: source.root },
              });
              yield* workspace.materialize({ install: "skip" });
              expect(
                yield* fs.readFileString("/application/apps/web/email.ts")
              ).toBe("export const email = true;");
            })
        );
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "inspects external choices owned by an optional Add-on before it is selected",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("editorial");
      yield* Effect.gen(function* () {
        yield* authoredChoices;
        const fs = yield* FileSystem.FileSystem;
        const source = yield* fs.readFileString("/source/registry.json");
        const parsed = yield* Schema.decodeEffect(
          Schema.fromJsonString(
            Schema.Struct({
              items: Schema.Array(Schema.Struct({ name: Schema.String })),
            })
          )
        )(source);
        const app = parsed.items.findIndex(({ name }) => name === "app-web");
        const withoutGroup = applyEdits(
          source,
          modify(
            source,
            ["items", app, "meta", "nextHydra", "recipeGroups"],
            undefined,
            {}
          )
        );
        yield* fs.writeFileString(
          "/source/registry.json",
          applyEdits(
            withoutGroup,
            modify(
              withoutGroup,
              ["items", -1],
              {
                name: "gift",
                title: "Gift wrapping",
                type: "registry:item",
                meta: {
                  nextHydra: {
                    id: "example/gift",
                    kind: "add-on",
                    recipeGroups: [
                      {
                        id: "experience",
                        title: "Experience",
                        order: 1,
                        min: 1,
                        max: 1,
                        choices: [
                          {
                            value: "consumer",
                            title: "Consumer",
                            recipe: "/artifacts/consumer.json",
                          },
                        ],
                      },
                    ],
                  },
                },
              },
              {}
            )
          )
        );
        const workspaces = yield* Workspaces;
        yield* workspaces.withSource(
          { kind: "working-tree", root: "/source" },
          ({ source: captured, registry }) =>
            Effect.gen(function* () {
              const acquired = yield* acquireRegistry(captured.root, {
                inspect: true,
                registry,
                selection: { ...selection, recipes: {} },
              });
              const chosen = { ...selection, addOns: ["gift"] };
              const groups = yield* recipeChoiceGroups(
                acquired.registry,
                chosen,
                acquired.references
              );
              expect(groups[0]?.choices).toEqual([
                expect.objectContaining({
                  value: "consumer",
                  disabledReason: undefined,
                }),
              ]);
              const workspace = yield* workspaces.fresh({
                destination: "/application",
                name: "shop",
                selection: chosen,
                source: { kind: "working-tree", root: captured.root },
                inspection: { acquired, sourceRegistry: registry },
              });
              yield* workspace.materialize({ install: "skip" });
              expect(
                yield* fs.readFileString("/application/apps/web/experience.ts")
              ).toBe('export const experience = "consumer";\n');
            })
        );
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "retains the inspected artifact and rejects a change before publication",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("editorial");
      yield* Effect.gen(function* () {
        yield* authoredChoices;
        const fs = yield* FileSystem.FileSystem;
        const workspaces = yield* Workspaces;
        yield* workspaces.withSource(
          { kind: "working-tree", root: "/source" },
          ({ source, registry }) =>
            Effect.gen(function* () {
              const acquired = yield* acquireRegistry(source.root, {
                registry,
                selection,
                inspect: true,
              });
              const artifact = yield* fs.readFileString(
                "/artifacts/consumer.json"
              );
              yield* fs.writeFileString(
                "/artifacts/consumer.json",
                applyEdits(
                  artifact,
                  modify(
                    artifact,
                    ["files", 0, "content"],
                    'export const experience = "changed";\n',
                    {}
                  )
                )
              );
              const workspace = yield* workspaces.fresh({
                name: "shop",
                destination: "/application",
                source: { kind: "working-tree", root: source.root },
                selection,
                inspection: { sourceRegistry: registry, acquired },
              });
              const error = yield* workspace
                .materialize({ install: "skip" })
                .pipe(Effect.flip);
              expect(error._tag).toBe("SourceChanged");
              expect(yield* fs.exists("/application")).toBeFalsy();
            })
        );
      }).pipe(Effect.provide(layer));
    })
);
