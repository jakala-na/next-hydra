import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { loadRegistry } from "shadcn/registry";

import type { Selection } from "../src/model.ts";
import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";
import { composedWebTypeErrors } from "./fixtures/composed-web-types.ts";
import { sourcePackageClosure } from "./fixtures/source-package-closure.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
for (const auth of ["clerk", "workos"]) {
  const selections: readonly Selection[] = [
    {
      providers: { auth, cms: "contentstack", commerce: "commercetools" },
      addOns: [],
    },
    {
      providers: { auth, cms: "contentstack", commerce: "shopify" },
      addOns: ["commerce-shopify-customer-accounts"],
      recipes: {
        "commerce.purchasing": ["b2c"],
        "commerce.checkout": ["hosted"],
      },
    },
    {
      providers: { auth, cms: "contentstack", commerce: "shopify" },
      addOns: [],
      recipes: {
        "commerce.purchasing": ["b2b"],
        "commerce.checkout": ["hosted"],
      },
    },
    {
      providers: { auth, cms: "contentstack", commerce: "commercetools" },
      addOns: [],
      recipes: {
        "commerce.purchasing": ["b2c"],
        "commerce.checkout": ["hosted"],
      },
    },
  ];
  for (const selection of selections) {
    it.effect(
      `checks order pages in ${auth}/${selection.providers.commerce}/${selection.recipes?.["commerce.purchasing"]?.join(",")}/hosted`,
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const registry = yield* Effect.promise(
            async () =>
              await loadRegistry({ cwd: root, registryFile: "registry.json" })
          );
          const selected = yield* selectRegistryItems(registry, selection);
          const closure = yield* sourcePackageClosure(root, registry, selected);
          const definitions = yield* readTemplateDefinitions(
            selected.selectedItems,
            new Set()
          );
          const bindings = [...definitions].flatMap(([owner, definition]) =>
            (definition.slotBindings ?? []).map((binding) => ({
              ...binding,
              owner,
            }))
          );
          const output = new Map(closure.sources);
          for (const definition of definitions.values()) {
            for (const template of definition.templates ?? []) {
              output.set(
                template.target,
                yield* renderTemplate(
                  template,
                  bindings.filter(({ target }) => target === template.target),
                  yield* fs.readFileString(`${root}/${template.source}`),
                  (file) => fs.readFileString(`${root}/${file}`)
                )
              );
            }
          }
          expect(
            output.has("apps/web/app/[locale]/account/orders/page.tsx")
          ).toBeTruthy();
          expect(
            output.has("apps/web/app/[locale]/account/orders/[id]/page.tsx")
          ).toBeTruthy();
          expect(
            composedWebTypeErrors(
              root,
              output,
              auth,
              selection.providers.commerce
            )
          ).toEqual([]);
        }).pipe(Effect.provide(NodeServices.layer)),
      { timeout: 120_000 }
    );
  }
}
