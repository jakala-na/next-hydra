import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));

for (const b2b of [false, true]) {
  it.effect(
    `composes ${b2b ? "B2B" : "B2C"} provisioning schemas through the CLI recipe`,
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const selected = yield* selectRegistryItems(registry, {
          addOns: b2b ? ["commerce-shopify-b2b"] : [],
          providers: {
            auth: "clerk",
            cms: "contentstack",
            commerce: "shopify",
          },
        });
        const definitions = yield* readTemplateDefinitions(
          selected.selectedItems,
          new Set()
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
        ).toBe(b2b);
        expect(
          selected.requirements.some(
            (requirement) =>
              requirement.target === "apps/cli/package.json" &&
              requirement.name === "@repo/commerce-b2b"
          )
        ).toBe(b2b);
        expect(output).toContain("ProvisioningInputModels");
        expect(output).toContain("authDataProvisionerLayer");
        expect(output.includes("b2bProvisioningProfileLayer")).toBe(b2b);
      }).pipe(Effect.provide(NodeServices.layer))
  );
}
