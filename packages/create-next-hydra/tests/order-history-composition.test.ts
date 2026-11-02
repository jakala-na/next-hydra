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
      addOns: ["commerce-commercetools-api"],
      providers: { auth, cms: "contentstack", commerce: "commercetools" },
    },
    {
      addOns: ["commerce-shopify-customer-accounts", "commerce-shopify-api"],
      providers: { auth, cms: "contentstack", commerce: "shopify" },
      recipes: {
        "commerce.checkout": ["hosted"],
        "commerce.purchasing": ["b2c"],
      },
    },
    {
      addOns: ["commerce-shopify-api"],
      providers: { auth, cms: "contentstack", commerce: "shopify" },
      recipes: {
        "commerce.checkout": ["hosted"],
        "commerce.purchasing": ["b2b"],
      },
    },
    {
      addOns: ["commerce-commercetools-api"],
      providers: { auth, cms: "contentstack", commerce: "commercetools" },
      recipes: {
        "commerce.checkout": ["hosted"],
        "commerce.purchasing": ["b2c"],
      },
    },
    {
      addOns: ["commerce-shopify-api"],
      providers: { auth, cms: "contentstack", commerce: "shopify" },
      recipes: {
        "commerce.checkout": ["hosted"],
        "commerce.purchasing": ["b2c"],
      },
    },
    ...["b2c", "b2b"].map((mode) => ({
      addOns: ["commerce-commercetools-api"],
      providers: { auth, cms: "contentstack", commerce: "commercetools" },
      recipes: {
        "commerce.checkout": ["custom"],
        "commerce.purchasing": [mode],
      },
    })),
  ];
  for (const [index, selection] of selections.entries()) {
    it.effect(
      `checks order pages and optional HTTP API in ${auth}/${selection.providers.commerce}/${index}`,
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
          const hasAccountPages =
            selection.providers.commerce !== "shopify" ||
            selection.recipes?.["commerce.purchasing"]?.includes("b2b") ===
              true ||
            selection.addOns.includes("commerce-shopify-customer-accounts");
          expect(
            output.has("apps/web/app/[locale]/account/orders/page.tsx")
          ).toBe(hasAccountPages);
          expect(
            output.has("apps/web/app/[locale]/account/orders/[id]/page.tsx")
          ).toBe(hasAccountPages);
          expect(
            output.has("apps/web/app/api/commerce/[[...rest]]/route.ts")
          ).toBeTruthy();
          expect(selected.selectedItems.map(({ name }) => name)).not.toContain(
            "commerce-order-workflow"
          );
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
