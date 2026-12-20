import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";

import { describeCatalog, renderCatalog } from "../src/catalog-command.ts";
import { selectRegistryItems } from "../src/selection.ts";
import type { RegistryCatalog } from "../src/shadcn.ts";
import { Workspaces } from "../src/workspaces.ts";
import { memoryWorkspace } from "./fixtures/memory-workspace.ts";

const provider = (name: string, slot: "cms" | "search", namespace: string) => ({
  meta: {
    nextHydra: {
      binding: { specifier: `workspace:@example/${name}@*` },
      id: `${namespace}/${slot}/atlas`,
      kind: "provider",
      slot,
    },
  },
  name,
  registryDependencies: ["atlas"],
  type: "registry:item" as const,
});

const source: RegistryCatalog = {
  homepage: "",
  items: [
    { name: "app-web", type: "registry:item" },
    { name: "atlas", type: "registry:item" },
    provider("partner-editor", "cms", "partner"),
    provider("editor", "cms", "local"),
    provider("indexer", "search", "local"),
    {
      name: "old-reports",
      type: "registry:item",
      meta: { nextHydra: { id: "local/add-on/store/reports", kind: "add-on" } },
    },
  ],
  name: "local",
};

it.effect(
  "resolves names by namespace and slot while preserving raw item dependencies",
  () =>
    Effect.gen(function* () {
      for (const cms of [
        "atlas",
        "local:atlas",
        "local/cms/atlas",
        "editor",
        "partner:atlas",
      ]) {
        const result = yield* selectRegistryItems(source, {
          addOns: ["store/reports"],
          providers: { cms, search: "atlas" },
        });
        expect(new Set(result.selectedItems.map((item) => item.name))).toEqual(
          new Set([
            "app-web",
            "atlas",
            "old-reports",
            "indexer",
            cms === "partner:atlas" ? "partner-editor" : "editor",
          ])
        );
      }
      const catalog = renderCatalog(yield* describeCatalog(source), false);
      expect(catalog).toContain("partner:atlas (partner/cms/atlas)");
      expect(catalog).toContain("--add-on store/reports");
    })
);

it.effect(
  "keeps a configured publisher's provider and its bare dependency local to that registry",
  () =>
    Effect.gen(function* () {
      const layer = yield* memoryWorkspace("editorial", {
        registryReferences: new Map([
          ["@partner/cms/editorial", "/provider.json"],
          ["@partner/web", "/dependency.json"],
        ]),
      });
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString(
          "/provider.json",
          JSON.stringify({
            meta: {
              nextHydra: {
                binding: { specifier: "workspace:@partner/editor@*" },
                id: "partner/cms/editorial",
                kind: "provider",
                slot: "cms",
              },
            },
            name: "editorial",
            registryDependencies: ["web"],
            type: "registry:item",
          })
        );
        yield* fs.writeFileString(
          "/dependency.json",
          JSON.stringify({
            files: [
              {
                type: "registry:file",
                path: "remote.ts",
                target: "~/apps/web/partner.ts",
                content: "export const partner = true;",
              },
            ],
            name: "web",
            type: "registry:item",
          })
        );
        const workspace = yield* (yield* Workspaces).fresh({
          destination: "/application",
          name: "site",
          selection: { addOns: [], providers: { cms: "partner:editorial" } },
          source: { kind: "working-tree", root: "/source" },
        });
        yield* workspace.materialize({ install: "skip" });
        expect(
          yield* fs.readFileString("/application/apps/web/partner.ts")
        ).toBe("export const partner = true;");
        expect(
          yield* fs.exists("/application/apps/web/article.ts")
        ).toBeFalsy();
      }).pipe(Effect.provide(layer));
    })
);

it.effect("rejects mismatched IDs returned by a qualified registry", () =>
  Effect.gen(function* () {
    const layer = yield* memoryWorkspace("editorial", {
      registryReferences: new Map([
        ["@partner/add-on/store/reports", "/reports.json"],
      ]),
    });
    yield* Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      for (const id of ["local/add-on/store/reports", "partner/add-on/other"]) {
        yield* fs.writeFileString(
          "/reports.json",
          JSON.stringify({
            meta: { nextHydra: { id, kind: "add-on" } },
            name: "reports",
            type: "registry:item",
          })
        );
        const workspace = yield* (yield* Workspaces).fresh({
          destination: "/application",
          name: "site",
          selection: { addOns: ["partner:store/reports"], providers: {} },
          source: { kind: "working-tree", root: "/source" },
        });
        const error = yield* workspace
          .materialize({ install: "skip" })
          .pipe(Effect.flip);
        expect(error._tag).toBe("InvalidComposition");
        expect(error.message).toContain("@partner");
      }
    }).pipe(Effect.provide(layer));
  })
);

it.effect(
  "round-trips nested public names that overlap a full selection ID",
  () =>
    Effect.gen(function* () {
      const nested = provider("nested", "cms", "local");
      nested.meta.nextHydra.id = "local/cms/local/cms/atlas";
      const registry = { ...source, items: [...source.items, nested] };
      const { catalog } = yield* describeCatalog(registry);
      for (const item of catalog.providers.filter(
        (choice) => choice.slot === "cms"
      )) {
        for (const cms of [item.id, item.selectionName]) {
          const selected = yield* selectRegistryItems(registry, {
            providers: { cms },
            addOns: [],
          });
          expect(selected.selectedItems.map((entry) => entry.name)).toContain(
            item.name
          );
        }
      }
    })
);

it.effect(
  "includes ordinary registry items and their dependencies in the graph",
  () =>
    Effect.gen(function* () {
      const registry = {
        ...source,
        items: [
          ...source.items,
          {
            name: "helper",
            type: "registry:item" as const,
            registryDependencies: ["atlas"],
          },
        ],
      };
      const { catalog } = yield* describeCatalog(
        registry,
        undefined,
        true,
        undefined,
        true
      );
      expect(catalog.nodes?.map((item) => item.id)).toContain("atlas");
      expect(catalog.edges).toContainEqual({
        from: "helper",
        to: "atlas",
        reference: "atlas",
        kind: "dependency",
      });
    })
);
