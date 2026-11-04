import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";
import { composedWebTypeErrors } from "./fixtures/composed-web-types.ts";
import { sourcePackageClosure } from "./fixtures/source-package-closure.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
it.effect("requires authenticated purchasing for Shopify customer lists", () =>
  Effect.gen(function* () {
    const registry = yield* Effect.promise(() =>
      loadRegistry({ cwd: root, registryFile: "registry.json" })
    );
    const error = yield* selectRegistryItems(registry, {
      providers: { auth: "clerk", commerce: "shopify", cms: "contentstack" },
      addOns: ["commerce-shopping-lists"],
      recipes: {
        "commerce.purchasing": ["b2c"],
        "commerce.checkout": ["hosted"],
      },
    }).pipe(Effect.flip);
    expect(error.message).toContain(
      "next-hydra/add-on/shopify-customer-accounts"
    );
  }).pipe(Effect.provide(NodeServices.layer))
);
for (const commerce of ["commercetools", "shopify"]) {
  for (const auth of ["clerk", "workos"]) {
    for (const flavor of ["b2c", "b2b"]) {
      for (const checkout of commerce === "commercetools" && flavor === "b2c"
        ? ["custom", "hosted"]
        : [commerce === "shopify" ? "hosted" : "custom"]) {
        for (const enabled of [false, true]) {
          it.effect(
            `composes ${auth}/${commerce}/${flavor}/${checkout} with shopping lists ${enabled}`,
            () =>
              Effect.gen(function* () {
                const registry = yield* Effect.promise(() =>
                  loadRegistry({ cwd: root, registryFile: "registry.json" })
                );
                const selection = yield* selectRegistryItems(registry, {
                  providers: { auth, commerce, cms: "contentstack" },
                  addOns: enabled
                    ? [
                        "commerce-shopping-lists",
                        ...(commerce === "shopify" && flavor === "b2c"
                          ? ["commerce-shopify-customer-accounts"]
                          : []),
                      ]
                    : [],
                  recipes: {
                    "commerce.purchasing": [flavor],
                    "commerce.checkout": [checkout],
                  },
                });
                const closure = yield* sourcePackageClosure(
                  root,
                  registry,
                  selection
                );
                const sql = enabled && commerce === "shopify";
                expect(
                  closure.sources.has(
                    "packages/commerce-core/shopping-lists/postgres/index.ts"
                  )
                ).toBe(sql);
                expect(
                  closure.sources.has(
                    "packages/commerce-commercetools/shopping-lists/index.ts"
                  )
                ).toBe(enabled && commerce === "commercetools");
                const core = closure.manifests.get(
                  "packages/commerce-core/package.json"
                );
                const manifest = JSON.parse(
                  new TextDecoder().decode(core?.content)
                );
                expect(
                  manifest.dependencies?.["@repo/db"] === "workspace:*"
                ).toBe(sql);
                expect(manifest.devDependencies?.["@repo/db"]).toBeUndefined();
                if (sql) {
                  const migration = selection.selectedItems
                    .flatMap((item) => item.files ?? [])
                    .filter(
                      (file) =>
                        file.target?.startsWith("~/packages/db/migrations/") &&
                        file.target.includes("commerce-shopping-lists")
                    );
                  expect(migration).toHaveLength(1);
                }
                const definitions = yield* readTemplateDefinitions(
                  selection.selectedItems,
                  new Set()
                );
                const bindings = [...definitions].flatMap(
                  ([owner, definition]) =>
                    (definition.slotBindings ?? []).map((binding) => ({
                      ...binding,
                      owner,
                    }))
                );
                const fs = yield* FileSystem.FileSystem;
                const targets = [
                  `packages/commerce-${commerce}/additional-services.ts`,
                  "packages/auth-contract/permissions/storefront.ts",
                  "packages/auth-contract/permissions/admin.ts",
                ];
                const rendered = new Map(closure.sources);
                for (const definition of definitions.values())
                  for (const template of definition.templates ?? []) {
                    const source = yield* fs.readFileString(
                      `${root}/${template.source}`
                    );
                    rendered.set(
                      template.target,
                      yield* renderTemplate(
                        template,
                        bindings.filter(
                          (binding) => binding.target === template.target
                        ),
                        source,
                        (file) => fs.readFileString(root + file)
                      )
                    );
                  }
                expect(
                  rendered.get(targets[0]!)?.includes("shoppingListsLayer")
                ).toBe(enabled);
                expect(
                  rendered
                    .get(targets[1]!)
                    ?.includes("company.shoppingLists.create") ?? false
                ).toBe(enabled && flavor === "b2b");
                expect(
                  rendered
                    .get(targets[2]!)
                    ?.includes("company.shoppingLists.") ?? false
                ).toBe(false);
                expect(
                  rendered
                    .get("apps/web/lib/app-runtime.ts")
                    ?.includes("withShoppingListAuthorization")
                ).toBe(enabled);
                if (enabled) {
                  const policyModule = `@repo/commerce-${flavor}/shopping-lists/layer`;
                  expect(rendered.get("apps/web/lib/app-runtime.ts")).toContain(
                    policyModule
                  );
                  const runtime = "apps/web/lib/app-runtime.ts";
                  rendered.set(
                    runtime,
                    `${rendered.get(runtime)}\nimport { ShoppingLists as ProofShoppingLists } from "@repo/commerce-core/services/shopping-lists";\nexport const shoppingListsProof = () => AppRuntime.runPromise(ProofShoppingLists);\n`
                  );
                  expect(
                    composedWebTypeErrors(root, rendered, auth, commerce)
                  ).toEqual([]);
                }
              }).pipe(Effect.provide(NodeServices.layer))
          );
        }
      }
    }
  }
}
