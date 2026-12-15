import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";

import { Composition } from "../src/composition.ts";
import { Workspaces } from "../src/workspaces.ts";
import { memoryWorkspace } from "./fixtures/memory-workspace.ts";

it.effect(
  "captures literal definition sources and renders their current values without imports",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("packages");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const registry = yield* fs.readFileString("/source/registry.json");
        yield* fs.writeFileString(
          "/source/registry.json",
          registry
            .replace('"slots": {}', '"slots": {"values": "string-array"}')
            .replace(
              '"templates": [',
              '"slotBindings": [{"target":"packages/tokens/index.ts","slot":"values","module":"feature-permissions.ts","export":"permissions"}], "templates": ['
            )
        );
        yield* fs.writeFileString(
          "/source/tokens.template.ts",
          "/*{% echo imports %}*/\nexport const permissions = {/*{{ slots.values }}*/};"
        );
        yield* fs.writeFileString(
          "/source/feature-permissions.ts",
          'export const permissions = ["members.invite"] as const;'
        );
        const composition = yield* Composition;
        const request = {
          name: "permissions-site",
          selection: { addOns: [], providers: {} },
          source: { kind: "working-tree", root: "/source" },
        } as const;
        const first = yield* composition.prepare(request);
        expect(first.inputs.files).toContain("feature-permissions.ts");
        expect(
          new TextDecoder().decode(
            first.files.find(
              (file) => file.target === "packages/tokens/index.ts"
            )?.content
          )
        ).toBe('export const permissions = ["members.invite"] as const;\n');
        yield* fs.writeFileString(
          "/source/feature-permissions.ts",
          'export const permissions = ["members.remove"] as const;'
        );
        const second = yield* composition.prepare(request);
        expect(
          new TextDecoder().decode(
            second.files.find(
              (file) => file.target === "packages/tokens/index.ts"
            )?.content
          )
        ).toBe('export const permissions = ["members.remove"] as const;\n');
      }).pipe(Effect.provide(layer));
    })
);

it.effect("assembles every locale from a selected message directory", () =>
  Effect.gen(function* () {
    const layer = yield* memoryWorkspace("packages");
    yield* Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const templates = ["en-US", "fr-FR"].map((locale) => ({
        slots: { messages: "json-object" },
        source: `shared/${locale}.json`,
        target: `packages/i18n/messages/${locale}.json`,
      }));
      yield* fs.writeFileString(
        "/source/registry.json",
        JSON.stringify({
          homepage: "https://example.com",
          items: [
            {
              meta: {
                composition: { templates },
                nextHydra: { id: "example/app/web", kind: "package" },
              },
              name: "app-web",
              type: "registry:item",
            },
            {
              meta: {
                composition: { messageDirectory: "shop/registry/messages" },
                nextHydra: { id: "example/add-ons/shop", kind: "add-on" },
              },
              name: "shop",
              type: "registry:item",
            },
          ],
          name: "example",
        })
      );
      yield* fs.makeDirectory("/source/shared", { recursive: true });
      yield* fs.makeDirectory("/source/shop/registry/messages", {
        recursive: true,
      });
      for (const [locale, home, cart] of [
        ["en-US", "Home", "Cart"],
        ["fr-FR", "Accueil", "Panier"],
      ]) {
        yield* fs.writeFileString(
          `/source/shared/${locale}.json`,
          JSON.stringify({ web: { home } })
        );
        yield* fs.writeFileString(
          `/source/shop/registry/messages/${locale}.json`,
          JSON.stringify({ web: { cart } })
        );
      }
      const api = yield* Workspaces;
      for (const [name, addOns] of [
        ["site", []],
        ["store", ["shop"]],
      ] as const) {
        const workspace = yield* api.fresh({
          destination: `/${name}`,
          name,
          selection: { addOns: [...addOns], providers: {} },
          source: { kind: "working-tree", root: "/source" },
        });
        yield* workspace.materialize({ install: "skip" });
        const path = `/${name}/packages/i18n/messages`;
        const french = yield* fs.readFileString(`${path}/fr-FR.json`);
        const english = yield* fs.readFileString(`${path}/en-US.json`);
        expect(JSON.parse(french)).toEqual({
          web:
            name === "store"
              ? { cart: "Panier", home: "Accueil" }
              : { home: "Accueil" },
        });
        expect(JSON.parse(english)).toEqual({
          web:
            name === "store"
              ? { cart: "Cart", home: "Home" }
              : { home: "Home" },
        });
      }
    }).pipe(Effect.provide(layer));
  })
);

it.effect(
  "nests equal-priority wrappers by registry owner, independent of add-on selection order",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const api = yield* Workspaces;
        for (const [name, addOns] of [
          ["first", ["account", "a-outer"]],
          ["second", ["a-outer", "account"]],
        ] as const) {
          const workspace = yield* api.fresh({
            destination: `/${name}`,
            name,
            selection: { addOns: [...addOns], providers: {} },
            source: { kind: "working-tree", root: "/source" },
          });
          yield* workspace.materialize({ install: "skip" });
          expect(yield* fs.readFileString(`/${name}/apps/web/layout.tsx`)).toBe(
            'import { Account, Frame } from "./controls";\nimport { Outer } from "./outer";\n\nexport function Layout() {\n  return (\n    <Outer>\n      <Frame>\n        <main>\n          {\n            <header>\n              <Account />\n            </header>\n          }\n          Hello\n        </main>\n      </Frame>\n    </Outer>\n  );\n}\n'
          );
        }
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "refuses a broken template before publishing any application files",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const source = yield* fs.readFileString("/source/layout.template.tsx");
        const controls = yield* fs.readFileString("/source/controls.tsx");
        yield* fs.writeFileString(
          "/source/layout.template.tsx",
          source.replace("/*{% echo slots.providers.close %}*/", "")
        );
        const workspace = yield* (yield* Workspaces).fresh({
          destination: "/application",
          name: "broken-site",
          selection: { addOns: ["account"], providers: {} },
          source: { kind: "working-tree", root: "/source" },
        });
        expect(
          yield* workspace.materialize({ install: "skip" }).pipe(Effect.flip)
        ).toMatchObject({
          _tag: "InvalidComposition",
          message:
            "Error: layout.template.tsx must emit exactly one slots.providers.close",
        });
        expect(yield* fs.exists("/application")).toBeFalsy();
        expect(yield* fs.readFileString("/source/controls.tsx")).toBe(controls);
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "uses template ownership instead of copying precomposed package files back into the application",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("packages");
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const workspace = yield* (yield* Workspaces).fresh({
          destination: "/application",
          name: "tokens-site",
          selection: { addOns: [], providers: {} },
          source: { kind: "working-tree", root: "/source" },
        });
        yield* workspace.materialize({ install: "skip" });
        expect(
          yield* fs.readFileString("/application/packages/tokens/index.ts")
        ).toBe('export const token = "canonical";\n');
        expect(
          yield* fs.exists("/application/packages/tokens/optional.ts")
        ).toBeFalsy();
        expect(
          yield* fs.readFileString("/source/packages/tokens/index.ts")
        ).toBe('export const token = "previous composition";\n');
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "uses fragment exports in GraphQL spreads and local aliases in document references",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const workspace = yield* (yield* Workspaces).fresh({
          destination: "/application",
          name: "content-site",
          selection: { addOns: ["hero"], providers: {} },
          source: { kind: "working-tree", root: "/source" },
        });
        yield* workspace.materialize({ install: "skip" });
        const output = yield* (yield* FileSystem.FileSystem).readFileString(
          "/application/apps/web/query.ts"
        );
        expect(output).toBe(
          'import { HeroFields as HeroDocument } from "./hero-fragment";\n\nexport const document = `query Content { content { ...HeroFields } }`;\nexport const fragments = [HeroDocument];\n'
        );
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "composes configuration wrappers and invoked environment factories",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const workspace = yield* (yield* Workspaces).fresh({
          destination: "/application",
          name: "observed-site",
          selection: { addOns: ["instrumentation"], providers: {} },
          source: { kind: "working-tree", root: "/source" },
        });
        yield* workspace.materialize({ install: "skip" });
        const output = yield* (yield* FileSystem.FileSystem).readFileString(
          "/application/apps/web/configuration.ts"
        );
        expect(output).toBe(
          'import { configure, keys } from "./configuration-support";\n\nexport const config = configure({\n  features: [keys()],\n}) satisfies { features: unknown[] };\n'
        );
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "omits unselected layout slots and their surrounding optional markup",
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
        expect(
          yield* fs.readFileString(
            "/source/workspaces/editorial-site/apps/web/layout.tsx"
          )
        ).toBe(
          "export function Layout() {\n  return (\n    <main>\n      {}\n      Hello\n    </main>\n  );\n}\n"
        );
        expect(
          yield* fs.exists(
            "/source/workspaces/editorial-site/apps/web/controls.tsx"
          )
        ).toBeFalsy();
      }).pipe(Effect.provide(layer));
    })
);

it.effect(
  "renders selected wrapper and element bindings into the shared layout",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("application");
      yield* Effect.gen(function* () {
        const workspace = yield* (yield* Workspaces).fresh({
          destination: "/application",
          name: "account-site",
          selection: { addOns: ["account"], providers: {} },
          source: { kind: "working-tree", root: "/source" },
        });
        yield* workspace.materialize({ install: "skip" });
        const output = yield* (yield* FileSystem.FileSystem).readFileString(
          "/application/apps/web/layout.tsx"
        );
        expect(output).toBe(
          'import { Account, Frame } from "./controls";\n\nexport function Layout() {\n  return (\n    <Frame>\n      <main>\n        {\n          <header>\n            <Account />\n          </header>\n        }\n        Hello\n      </main>\n    </Frame>\n  );\n}\n'
        );
      }).pipe(Effect.provide(layer));
    })
);
