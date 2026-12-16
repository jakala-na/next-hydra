import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";
import { applyEdits, modify } from "jsonc-parser";
import { describe } from "vitest";
import { parse, parseAllDocuments } from "yaml";

import { Workspaces } from "../src/workspaces.ts";
import { memoryWorkspace } from "./fixtures/memory-workspace.ts";

const json = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown))
);

describe.each([
  { host: "web.my-app", name: "My App", packageName: "my-app" },
  { host: "web.my-app", name: "_My.App_", packageName: "my.app" },
  { host: "web.application", name: "!!!", packageName: "application" },
])("application identity for $name", ({ name, packageName, host }) => {
  it.effect(
    "normalizes package and host names without moving the destination",
    () =>
      Effect.gen(function* () {
        const layer = yield* memoryWorkspace("application");
        yield* Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const destination = `/projects/${name}`;
          const workspace = yield* (yield* Workspaces).fresh({
            destination,
            name,
            selection: { addOns: [], providers: {} },
            source: { kind: "working-tree", root: "/source" },
          });
          const result = yield* workspace.materialize({ install: "skip" });
          expect(result.destination).toBe(destination);
          expect(
            yield* json(yield* fs.readFileString(`${destination}/package.json`))
          ).toHaveProperty("name", packageName);
          expect(
            yield* json(
              yield* fs.readFileString(`${destination}/apps/web/package.json`)
            )
          ).toHaveProperty(["portless", "name"], host);
          expect(
            yield* fs.readFileString(`${destination}/apps/web/.env.example`)
          ).toContain(`http://${host}.localhost:1355`);
        }).pipe(Effect.provide(layer));
      })
  );
});

it.effect(
  "isolates DDEV projects and their URLs across named workspaces without changing local credentials",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const workspaces = yield* Workspaces;
        for (const name of ["editorial-site", "storefront-site"]) {
          const root = `/source/workspaces/${name}`;
          yield* fs.makeDirectory(root, { recursive: true });
          yield* fs.writeFileString(
            `${root}/next-hydra.json`,
            '{"addOns":["ddev"],"providers":{}}'
          );
          const workspace = yield* workspaces.named({
            name,
            sourceRoot: "/source",
          });
          yield* workspace.sync({ install: "skip" });
          yield* fs.writeFileString(
            `${root}/apps/backend/.env.local`,
            "DRUPAL_BASE_URL=https://existing-site.ddev.site:8443\n"
          );
          yield* workspace.sync({ install: "skip" });
          const config = yield* fs.readFileString(
            `${root}/apps/backend/.ddev/config.yaml`
          );
          expect(parse(config)).toEqual({
            docroot: "docroot",
            name,
            router_https_port: "8443",
            type: "drupal11",
          });
          expect(config).toContain("# Keep the router separate");
          expect(
            yield* fs.readFileString(`${root}/apps/backend/.env.example`)
          ).toBe(
            `DRUPAL_BASE_URL=https://${name}.ddev.site:8443\nOTHER_SITE=https://another-shared-backend.ddev.site:8443\n`
          );
          expect(
            yield* fs.readFileString(`${root}/apps/backend/.env.local`)
          ).toBe("DRUPAL_BASE_URL=https://existing-site.ddev.site:8443\n");
        }
      }).pipe(Effect.provide(layer));
    })
);

it.effect("uses the customer project identity for DDEV too", () =>
  Effect.gen(function* () {
    const layer = yield* memoryWorkspace("application");
    yield* Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspace = yield* (yield* Workspaces).fresh({
        destination: "/customer",
        name: "Garden Shop",
        selection: { addOns: ["ddev"], providers: {} },
        source: { kind: "working-tree", root: "/source" },
      });
      yield* workspace.materialize({ install: "skip" });
      expect(
        parse(
          yield* fs.readFileString("/customer/apps/backend/.ddev/config.yaml")
        )
      ).toHaveProperty("name", "garden-shop");
      expect(
        yield* fs.readFileString("/customer/apps/backend/.env.example")
      ).toContain("https://garden-shop.ddev.site:8443");
    }).pipe(Effect.provide(layer));
  })
);

it.effect(
  "initializes an empty definition with the shared application and no providers",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString(
          "/source/workspaces/editorial-site/next-hydra.json",
          "{}"
        );
        const workspace = yield* (yield* Workspaces).named({
          name: "editorial-site",
          sourceRoot: "/source",
        });
        yield* workspace.sync({ install: "skip" });
        expect(
          yield* fs.exists(
            "/source/workspaces/editorial-site/apps/web/layout.tsx"
          )
        ).toBeTruthy();
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "applies the definition's development port and removes it when deselected",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = "/source/workspaces/editorial-site";
        const definition = yield* fs.readFileString(`${root}/next-hydra.json`);
        yield* fs.writeFileString(
          `${root}/next-hydra.json`,
          applyEdits(
            definition,
            modify(definition, ["development"], { port: 4100 }, {})
          )
        );
        const workspace = yield* (yield* Workspaces).named({
          name: "editorial-site",
          sourceRoot: "/source",
        });
        yield* workspace.sync({ install: "skip" });
        expect(
          yield* json(yield* fs.readFileString(`${root}/apps/web/package.json`))
        ).toHaveProperty(["portless", "appPort"], 4100);
        yield* fs.writeFileString(`${root}/next-hydra.json`, definition);
        yield* workspace.sync({ install: "skip" });
        expect(
          yield* json(yield* fs.readFileString(`${root}/apps/web/package.json`))
        ).not.toHaveProperty(["portless", "appPort"]);
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "gives a composed app a stable Portless host without changing its development commands",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const workspace = yield* (yield* Workspaces).named({
          name: "editorial-site",
          sourceRoot: "/source",
        });
        yield* workspace.sync({ install: "skip" });
        const output = "/source/workspaces/editorial-site/apps/web";
        const app = yield* fs
          .readFileString(`${output}/package.json`)
          .pipe(Effect.flatMap(json));
        expect(app.portless).toEqual({
          name: "web.editorial-site",
          script: "dev:next",
        });
        expect(app.scripts).toEqual({
          build: "next build",
          dev: "portless",
          "dev:next": "next dev",
        });
        expect(yield* fs.readFileString(`${output}/.env.example`)).toBe(
          "NEXT_PUBLIC_SITE_URL=http://web.editorial-site.localhost:1355\nNEXT_PUBLIC_OTHER_URL=http://other-web.localhost:1355\n"
        );
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "retains dependency versions while isolating pnpm discovery and lock importers to the composed application",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const workspace = yield* (yield* Workspaces).named({
          name: "editorial-site",
          sourceRoot: "/source",
        });
        yield* workspace.sync({ install: "skip" });
        const output = "/source/workspaces/editorial-site";
        const settings: unknown = parse(
          yield* fs.readFileString(`${output}/pnpm-workspace.yaml`)
        );
        expect(settings).toEqual({
          allowBuilds: { sharp: true },
          catalog: {
            next: "16.3.1",
            typescript: "npm:@typescript/typescript6@6.0.2",
          },
          packages: ["apps/*", "packages/*"],
          patchedDependencies: {},
        });
        const lock: unknown = parseAllDocuments(
          yield* fs.readFileString(`${output}/pnpm-lock.yaml`)
        )
          .at(-1)
          ?.toJS();
        expect(lock).toMatchObject({
          importers: {
            "apps/web": {
              dependencies: {
                next: { specifier: "catalog:", version: "16.3.1" },
              },
            },
          },
          lockfileVersion: "9.0",
          patchedDependencies: {},
          snapshots: { "next@16.3.1": {} },
        });
        expect(lock).not.toHaveProperty(["importers", "apps/other"]);
        expect(
          yield* fs.exists(`${output}/patches/unselected.patch`)
        ).toBeFalsy();
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "preserves pnpm's boot lockfile while composing the application dependency graph",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const [boot] = parseAllDocuments(
          yield* fs.readFileString("/source/pnpm-lock.yaml")
        );
        const workspace = yield* (yield* Workspaces).named({
          name: "editorial-site",
          sourceRoot: "/source",
        });
        yield* workspace.sync({ install: "skip" });
        const documents = parseAllDocuments(
          yield* fs.readFileString(
            "/source/workspaces/editorial-site/pnpm-lock.yaml"
          )
        );
        expect(documents).toHaveLength(2);
        expect(
          documents.every((document) => document.errors.length === 0)
        ).toBeTruthy();
        expect(documents[0]?.toJS()).toEqual(boot?.toJS());
        const application: unknown = documents[1]?.toJS();
        expect(application).toHaveProperty([
          "importers",
          "apps/web",
          "dependencies",
          "next",
        ]);
        expect(application).not.toHaveProperty(["importers", "apps/other"]);
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "initializes the shared application without bringing maintainer dependencies or lifecycle scripts",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const workspace = yield* (yield* Workspaces).fresh({
          destination: "/application",
          name: "garden-site",
          selection: { addOns: [], providers: {} },
          source: { kind: "working-tree", root: "/source" },
        });
        yield* workspace.materialize({ install: "skip" });
        const root = yield* fs
          .readFileString("/application/package.json")
          .pipe(Effect.flatMap(json));
        expect(root).toMatchObject({
          devDependencies: { portless: "0.15.6", turbo: "2.10.13" },
          engines: { node: "24.x" },
          name: "garden-site",
          packageManager: "pnpm@12.16.1",
          private: true,
        });
        // No dependencies, type or maintainer lifecycle and lint scripts
        // without the items that bring them.
        expect({
          keys: new Set(Object.keys(root)),
          scripts: root.scripts,
        }).toStrictEqual({
          keys: new Set([
            "devDependencies",
            "engines",
            "name",
            "packageManager",
            "private",
            "scripts",
          ]),
          scripts: {
            build: "turbo run build",
            dev: "turbo run dev",
            test: "turbo run test",
            typecheck: "turbo run typecheck",
          },
        });
        expect(root.devDependencies).not.toHaveProperty("maintainer-only");
        expect(
          yield* fs.exists("/application/apps/web/package.json")
        ).toBeTruthy();
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "brings the lint item's configuration, rules, tools and scripts, with rules from selected packages",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.makeDirectory("/source/lint");
        yield* fs.writeFileString(
          "/source/lint/oxlint.config.template.ts",
          "/*{% echo imports %}*/\n\nexport default [/*{% echo slots.extensions %}*/];\n"
        );
        yield* fs.writeFileString(
          "/source/lint/rules.ts",
          "export const rules = {};\n"
        );
        yield* fs.writeFileString(
          "/source/lint/extension.ts",
          "export const extensionConfig = {};\n"
        );
        const registry = yield* fs.readFileString("/source/registry.json");
        const items = (yield* Schema.decodeEffect(
          Schema.fromJsonString(
            Schema.Struct({ items: Schema.Array(Schema.Unknown) })
          )
        )(registry)).items.map((item) =>
          Schema.is(Schema.Struct({ name: Schema.Literal("app-web") }))(item)
            ? { ...item, registryDependencies: ["application-lint"] }
            : item
        );
        yield* fs.writeFileString(
          "/source/registry.json",
          applyEdits(
            registry,
            modify(
              registry,
              ["items"],
              [
                ...items,
                {
                  files: [
                    {
                      path: "lint/rules.ts",
                      target: "~/lint/rules.ts",
                      type: "registry:file",
                    },
                  ],
                  meta: {
                    composition: {
                      templates: [
                        {
                          slots: { extensions: "members" },
                          source: "lint/oxlint.config.template.ts",
                          target: "oxlint.config.ts",
                        },
                      ],
                    },
                    nextHydra: {
                      id: "example/recipes/application-lint",
                      kind: "recipe",
                      packages: [
                        {
                          cwd: ".",
                          name: "oxlint",
                          section: "devDependencies",
                          specifier: "1.78.0",
                        },
                      ],
                    },
                  },
                  name: "application-lint",
                  type: "registry:item",
                },
                ...["selected", "unselected"].map((name) => ({
                  files: [
                    {
                      path: "lint/extension.ts",
                      target: `~/lint/${name}.ts`,
                      type: "registry:file",
                    },
                  ],
                  meta: {
                    composition: {
                      slotBindings: [
                        {
                          as: `${name}Config`,
                          export: "extensionConfig",
                          module: `./lint/${name}.ts`,
                          slot: "extensions",
                          target: "oxlint.config.ts",
                        },
                      ],
                    },
                    nextHydra: {
                      id: `example/add-ons/${name}-lint`,
                      kind: "add-on",
                    },
                  },
                  name: `${name}-lint`,
                  registryDependencies: ["application-lint"],
                  type: "registry:item",
                })),
              ],
              {}
            )
          )
        );
        const workspace = yield* (yield* Workspaces).fresh({
          destination: "/application",
          name: "garden-site",
          selection: { addOns: ["selected-lint"], providers: {} },
          source: { kind: "working-tree", root: "/source" },
        });
        yield* workspace.materialize({ install: "skip" });
        expect(yield* fs.readFileString("/application/oxlint.config.ts")).toBe(
          'import { extensionConfig as selectedConfig } from "./lint/selected.ts";\n\nexport default [selectedConfig];\n'
        );
        expect(yield* fs.readFileString("/application/lint/rules.ts")).toBe(
          "export const rules = {};\n"
        );
        const root = yield* fs
          .readFileString("/application/package.json")
          .pipe(Effect.flatMap(json));
        expect(root).toMatchObject({
          devDependencies: { oxlint: "1.78.0" },
          scripts: {
            format:
              "effect-tsgo patch --typescript --oxlint && pnpm --recursive --if-present run typegen && ultracite fix",
            lint: "effect-tsgo patch --typescript --oxlint && pnpm --recursive --if-present run typegen && ultracite check",
          },
          type: "module",
        });
      }).pipe(Effect.provide(layer));
    })
);
