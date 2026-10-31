import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";
import { applyEdits, modify } from "jsonc-parser";

import { acquireRegistry } from "../src/registry.ts";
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
