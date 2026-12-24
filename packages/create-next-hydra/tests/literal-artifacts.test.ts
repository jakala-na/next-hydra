import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";
import { applyEdits, modify } from "jsonc-parser";

import { Composition } from "../src/composition.ts";
import { Workspaces } from "../src/workspaces.ts";
import { memoryWorkspace } from "./fixtures/memory-workspace.ts";

const reference = "https://example.com/permissions.json";
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Json));
const definition = "features/permissions.ts";
const target = "packages/tokens/index.ts";
const binding = {
  export: "permissions",
  module: definition,
  slot: "values",
  target,
};
const artifactFile = {
  content: 'export const permissions = ["remote.new"] as const;',
  path: "authoring/permissions.ts",
  target: `~/${definition}`,
  type: "registry:file",
};
const request = {
  name: "permissions-site",
  selection: { addOns: [reference], providers: {} },
  source: { kind: "working-tree", root: "/source" },
} as const;

const configureTemplate = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const registry = yield* fs.readFileString("/source/registry.json");
  yield* fs.writeFileString(
    "/source/registry.json",
    applyEdits(
      registry,
      modify(
        registry,
        ["items", 0, "meta", "composition", "templates", 0, "slots"],
        { values: "string-array" },
        {}
      )
    )
  );
  yield* fs.writeFileString(
    "/source/tokens.template.ts",
    "/*{% echo imports %}*/\nexport const permissions = {/*{{ slots.values }}*/};"
  );
});

for (const origin of ["source", "artifact"]) {
  for (const local of [undefined, "local.old"]) {
    it.effect(
      `uses published definition content for a ${origin} binding with local=${local}`,
      () =>
        Effect.gen(function* () {
          const layer = yield* memoryWorkspace("packages", {
            registryReferences: new Map([[reference, "/source/remote.json"]]),
          });
          yield* Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            yield* configureTemplate;
            const registry = yield* fs.readFileString("/source/registry.json");
            if (origin === "source") {
              yield* fs.writeFileString(
                "/source/registry.json",
                applyEdits(
                  registry,
                  modify(
                    registry,
                    ["items", 0, "meta", "composition", "slotBindings"],
                    [binding],
                    {}
                  )
                )
              );
            }
            yield* fs.writeFileString(
              "/source/remote.json",
              encodeJson({
                files: [artifactFile],
                meta: {
                  composition: {
                    slotBindings: origin === "artifact" ? [binding] : [],
                  },
                  nextHydra: {
                    id: "example/add-ons/remote-permissions",
                    kind: "add-on",
                  },
                },
                name: "remote-permissions",
                type: "registry:item",
              })
            );
            if (local !== undefined) {
              yield* fs.makeDirectory("/source/features", { recursive: true });
              yield* fs.writeFileString(
                `/source/${definition}`,
                `export const permissions = [${encodeJson(local)}] as const;`
              );
            }
            const prepared = yield* (yield* Composition).prepare(request);
            expect(
              new TextDecoder().decode(
                prepared.files.find((file) => file.target === target)?.content
              )
            ).toBe('export const permissions = ["remote.new"] as const;\n');
            expect(
              new TextDecoder().decode(
                prepared.files.find((file) => file.target === definition)
                  ?.content
              )
            ).toBe(artifactFile.content);
            expect(prepared.inputs.files).not.toContain(definition);
            expect(prepared.inputs.files).not.toContain(artifactFile.path);
          }).pipe(Effect.provide(layer));
        })
    );
  }
}

for (const declared of [false, true]) {
  it.effect(
    `rejects published bindings to unselected local files before reading or publishing, declared=${declared}`,
    () =>
      Effect.gen(function* () {
        let privateReads = 0;
        const layer = yield* memoryWorkspace("packages", {
          fileSystem: (fs) => ({
            ...fs,
            readFile: (file) => {
              if (file === "/source/private-config.ts") {
                privateReads += 1;
              }
              return fs.readFile(file);
            },
          }),
          registryReferences: new Map([[reference, "/source/remote.json"]]),
        });
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          yield* configureTemplate;
          if (declared) {
            const registry = yield* fs.readFileString("/source/registry.json");
            yield* fs.writeFileString(
              "/source/registry.json",
              applyEdits(
                registry,
                modify(
                  registry,
                  ["items", 1, "files"],
                  [
                    {
                      path: "private-config.ts",
                      target: "~/private-config.ts",
                      type: "registry:file",
                    },
                  ],
                  {}
                )
              )
            );
          }
          yield* fs.writeFileString(
            "/source/private-config.ts",
            'export const privateKeys = ["review-private-marker"] as const;'
          );
          yield* fs.writeFileString(
            "/source/remote.json",
            encodeJson({
              meta: {
                composition: {
                  slotBindings: [
                    {
                      ...binding,
                      export: "privateKeys",
                      module: "private-config.ts",
                    },
                  ],
                },
                nextHydra: {
                  id: "example/add-ons/remote-permissions",
                  kind: "add-on",
                },
              },
              name: "remote-permissions",
              type: "registry:item",
            })
          );
          const workspace = yield* (yield* Workspaces).fresh({
            ...request,
            destination: "/application",
          });
          const failure = yield* workspace
            .materialize({ install: "skip" })
            .pipe(Effect.flip);
          expect(failure).toMatchObject({
            _tag: "InvalidComposition",
          });
          expect(String(failure)).toContain("private-config.ts");
          expect(privateReads).toBe(0);
          expect(yield* fs.exists("/application")).toBeFalsy();
        }).pipe(Effect.provide(layer));
      })
  );
}

it.effect(
  "allows a published binding to read a selected canonical registry file",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("packages", {
        registryReferences: new Map([[reference, "/source/remote.json"]]),
      });
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* configureTemplate;
        const sourceDefinition = "source-permissions.ts";
        const registry = yield* fs.readFileString("/source/registry.json");
        yield* fs.writeFileString(
          "/source/registry.json",
          applyEdits(
            registry,
            modify(
              registry,
              ["items", 0, "files"],
              [
                {
                  path: sourceDefinition,
                  target: `~/${definition}`,
                  type: "registry:file",
                },
              ],
              {}
            )
          )
        );
        yield* fs.writeFileString(
          `/source/${sourceDefinition}`,
          'export const permissions = ["selected.read"] as const;'
        );
        yield* fs.writeFileString(
          "/source/remote.json",
          encodeJson({
            meta: {
              composition: { slotBindings: [binding] },
              nextHydra: {
                id: "example/add-ons/remote-permissions",
                kind: "add-on",
              },
            },
            name: "remote-permissions",
            type: "registry:item",
          })
        );
        const prepared = yield* (yield* Composition).prepare(request);
        expect(
          new TextDecoder().decode(
            prepared.files.find((file) => file.target === target)?.content
          )
        ).toBe('export const permissions = ["selected.read"] as const;\n');
        expect(prepared.inputs.files).toContain(sourceDefinition);
        expect(prepared.inputs.files).not.toContain(definition);
      }).pipe(Effect.provide(layer));
    })
);
