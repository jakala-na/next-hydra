import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));

for (const { b2b, data } of [
  { b2b: false, data: true },
  { b2b: true, data: true },
  { b2b: true, data: false },
]) {
  it.effect(
    `composes ${b2b ? "B2B" : "B2C"} data import ${data ? "with" : "without"} the starter data add-on`,
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const selected = yield* selectRegistryItems(registry, {
          addOns: data ? ["commerce-data"] : [],
          recipes: {
            "commerce.purchasing": [b2b ? "b2b" : "b2c"],
            "commerce.checkout": ["hosted"],
            ...(b2b ? { "administration.host": ["admin"] } : {}),
          },
          providers: {
            auth: "clerk",
            cms: "contentstack",
            commerce: "shopify",
          },
        });
        const definitions = yield* readTemplateDefinitions(
          selected.selectedItems
        );
        const template = definitions
          .get("workspace-cli")
          ?.templates?.find(
            (entry) => entry.target === "apps/cli/src/program.ts"
          );
        if (!template) {
          return yield* Effect.die("Missing CLI composition template");
        }
        const bindings = [...definitions.entries()].flatMap(
          ([owner, definition]) =>
            (definition.slotBindings ?? [])
              .filter((binding) => binding.target === template.target)
              .map((binding) => ({ ...binding, owner }))
        );
        const output = yield* renderTemplate(
          template,
          bindings,
          yield* fs.readFileString(`${root}${template.source}`)
        );
        expect(
          output.includes("@repo/commerce-b2b/provisioning/input-models")
        ).toBe(b2b && data);
        expect(
          selected.requirements.some(
            (requirement) =>
              requirement.target === "apps/cli/package.json" &&
              requirement.name === "@repo/commerce-b2b"
          )
        ).toBe(b2b);
        expect(output).toContain("ProvisioningInputModels");
        expect(output).toContain("authDataProvisionerLayer");
        expect(output.includes("b2bProvisioningProfileLayer")).toBe(
          b2b && data
        );
      }).pipe(Effect.provide(NodeServices.layer))
  );
}
