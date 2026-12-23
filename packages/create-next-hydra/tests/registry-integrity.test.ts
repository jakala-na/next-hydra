import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { format } from "oxfmt";
import { loadRegistry } from "shadcn/registry";
import { isIdentifier, isJsxText, isLiteralExpression } from "typescript/ast";
import type { Node } from "typescript/ast";
import { API } from "typescript/sync";

import { runtime } from "../src/runtime.ts";
import { registryIndex } from "../src/selection.ts";
import { renderTemplate, readTemplateDefinitions } from "../src/templates.ts";
import type { Binding } from "../src/templates.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));

it.effect(
  "keeps first-party selection IDs and capability references in their declared namespaces",
  () =>
    Effect.gen(function* () {
      const { namespace, metadataByName } = yield* registryIndex(
        yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        )
      );
      const definitions = [...metadataByName.values()];
      const ids = new Map(definitions.map((item) => [item.id, item.kind]));
      const capabilities = new Set(
        definitions.flatMap((item) => item.compatibility?.provides ?? [])
      );
      const issues: string[] = [];
      for (const item of definitions) {
        const category = item.kind === "provider" ? item.slot : item.kind;
        if (!item.id.startsWith(`${namespace}/${category}/`)) {
          issues.push(`${item.kind} has unexpected ID ${item.id}`);
        }
        const check = (references: readonly string[] = [], kind?: string) => {
          for (const id of references) {
            if (!ids.has(id) || (kind && ids.get(id) !== kind)) {
              issues.push(
                `${item.id} refers to unknown ${kind ?? "selection"} ${id}`
              );
            }
          }
        };
        check(item.compatibility?.requires);
        check(item.compatibility?.conflicts);
        for (const condition of item.conditionalDependencies ?? []) {
          check(condition.recipeIds, "recipe");
          check(condition.providerIds, "provider");
          check(condition.addOnIds, "add-on");
          check(condition.excludeAddOns, "add-on");
        }
        for (const id of item.compatibility?.requiresCapabilities ?? []) {
          if (!capabilities.has(id)) {
            issues.push(`${item.id} requires unknown capability ${id}`);
          }
        }
      }
      expect(
        [...capabilities].filter(
          (id) => !id.startsWith(`${namespace}/capability/`)
        )
      ).toEqual([]);
      expect(issues).toEqual([]);
    })
);

function sourceStructure(file: string, code: string) {
  using api = new API();
  using parsed = api.createSourceFile(file, code);
  const structure: (string | number)[] = [];
  const visit = (node: Node) => {
    structure.push(node.kind);
    if (isIdentifier(node) || isLiteralExpression(node)) {
      structure.push(node.text);
    } else if (isJsxText(node)) {
      structure.push(node.text.replaceAll(/\s*\n\s*/gu, " ").trim());
    }
    node.forEachChild(visit);
    structure.push("end");
  };
  visit(parsed.sourceFile);
  return structure;
}

it.effect(
  "verifies every production template using its declared input type",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const registry = yield* Effect.promise(
        async () =>
          await loadRegistry({ cwd: root, registryFile: "registry.json" })
      );
      const declarations = yield* readTemplateDefinitions(registry.items);
      const definitions = [
        ...new Map(
          [...declarations.values()].flatMap((definition) =>
            (definition.templates ?? []).map(
              (template) => [template.source, template] as const
            )
          )
        ).values(),
      ];
      for (const template of definitions) {
        const authored = yield* fs.readFileString(
          path.join(root, template.source)
        );
        const jsonSlot = Object.keys(template.slots).find(
          (slot) => template.slots[slot] === "json-object"
        );
        if (jsonSlot !== undefined) {
          const fixture = {
            templateVerification: { label: "Selected copy" },
          };
          const base = yield* renderTemplate(template, [], authored);
          const merged = yield* renderTemplate(
            template,
            [
              {
                export: "default",
                module: "fixture.json",
                owner: "test",
                slot: jsonSlot,
                target: template.target,
              },
            ],
            authored,
            () => Effect.succeed(JSON.stringify(fixture))
          );
          expect(JSON.parse(merged)).toEqual({
            ...JSON.parse(base),
            ...fixture,
          });
          continue;
        }
        if (Object.values(template.slots).includes("string-lines")) {
          const base = yield* renderTemplate(template, [], authored);
          const variables = { COMPOSITION_EXAMPLE: "selected" };
          const merged = yield* renderTemplate(
            template,
            Object.keys(template.slots).map((slot) => ({
              export: "values",
              module: "fixture.ts",
              owner: "test",
              slot,
              target: template.target,
            })),
            authored,
            () =>
              Effect.succeed(
                'export const values = ["COMPOSITION_EXAMPLE=selected"] as const;'
              )
          );
          expect(parseEnv(merged)).toEqual({
            ...parseEnv(base),
            ...variables,
          });
          continue;
        }
        const formatted = yield* Effect.promise(
          async () => await format(template.source, authored)
        );
        expect({ source: template.source, errors: formatted.errors }).toEqual({
          source: template.source,
          errors: [],
        });
        const bindings: Binding[] = Object.keys(template.slots).map(
          (slot, index) => ({
            export: `Binding${index}`,
            module: `features/binding-${index}.ts`,
            owner: "test",
            slot,
            target: template.target,
          })
        );

        const read = (file: string) => {
          const binding = bindings.find((entry) => entry.module === file);
          return Effect.succeed(
            `export const ${binding?.export} = ["example.permission"] as const;`
          );
        };
        const before = yield* renderTemplate(
          template,
          bindings,
          authored,
          read
        );
        const after = yield* renderTemplate(
          template,
          bindings,
          formatted.code,
          read
        );
        const structure = (output: string) => ({
          source: template.source,
          output: sourceStructure(template.target, output),
        });
        expect(structure(after)).toEqual(structure(before));
      }
    }).pipe(Effect.provide(runtime))
);
