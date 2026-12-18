import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Layer } from "effect";

import { affectedWorkspaces } from "../src/affected-workspaces.ts";
import { Shadcn } from "../src/shadcn.ts";
import { SourceInventory } from "../src/source-inventory.ts";
import { Workspaces } from "../src/workspaces.ts";
import { liveWorkspace } from "./fixtures/live-workspace.ts";
import { fixture } from "./fixtures/workspace.ts";

const testRuntime = liveWorkspace.pipe(
  Layer.provideMerge(
    Shadcn.layer(new URL("../src/shadcn-worker.ts", import.meta.url))
  ),
  Layer.provideMerge(SourceInventory.layer),
  Layer.provideMerge(NodeServices.layer)
);

it.effect(
  "selects compositions before installation, including deleted provider files and shared dependencies",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { source } = yield* fixture("editorial");
        const fs = yield* FileSystem.FileSystem;
        const workspaces = yield* Workspaces;
        const [reference] = yield* workspaces.discover(source);
        if (reference === undefined) {
          return yield* Effect.die("Missing authored workspace");
        }
        yield* fs.makeDirectory(`${source}/workspaces/other-site`);
        yield* fs.writeFile(
          `${source}/workspaces/other-site/next-hydra.json`,
          yield* fs.readFile(
            `${source}/workspaces/${reference.name}/next-hydra.json`
          )
        );
        const inspection = Workspaces.of({
          ...workspaces,
          fresh: () =>
            Effect.die("Matrix selection must not install an application"),
          named: (request) =>
            workspaces.named(request).pipe(
              Effect.map((workspace) => ({
                ...workspace,
                explain: () =>
                  Effect.succeed({
                    destination: `${source}/workspaces/${request.name}`,
                    files: [
                      "packages/shared/helpers.ts",
                      request.name === reference.name
                        ? "packages/cms-one/component.ts"
                        : "packages/cms-two/component.ts",
                    ].map((file) => ({
                      origin: { kind: "source", owner: null, source: file },
                      target: file,
                    })),
                    sourceRoot: source,
                  }),
              }))
            ),
        });
        yield* Effect.gen(function* () {
          for (const documentation of ["README.md", "tools/oxlint/README.md"]) {
            expect(yield* affectedWorkspaces(source, [documentation])).toEqual(
              []
            );
          }
          expect(
            yield* affectedWorkspaces(source, ["packages/cms-one/deleted.ts"])
          ).toEqual([reference.name]);
          expect(
            yield* affectedWorkspaces(source, ["packages/shared/new-helper.ts"])
          ).toEqual(expect.arrayContaining([reference.name, "other-site"]));
          expect(
            yield* affectedWorkspaces(source, [
              `workspaces/${reference.name}/next-hydra.json`,
            ])
          ).toEqual([reference.name]);
          for (const sharedInput of [
            "pnpm-workspace.yaml",
            "tools/oxlint/anti-slop/index.ts",
            "tools/oxlint/anti-slop/effect/index.ts",
            "tools/oxlint/anti-slop/rules/no-object-parameters.ts",
          ]) {
            expect(yield* affectedWorkspaces(source, [sharedInput])).toEqual(
              expect.arrayContaining([reference.name, "other-site"])
            );
          }
        }).pipe(Effect.provideService(Workspaces, inspection));
      })
    ).pipe(Effect.provide(testRuntime))
);
