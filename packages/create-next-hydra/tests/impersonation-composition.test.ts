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
const composedSources = (
  registry: Parameters<typeof sourcePackageClosure>[1],
  selected: Parameters<typeof sourcePackageClosure>[2]
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const closure = yield* sourcePackageClosure(root, registry, selected);
    const definitions = yield* readTemplateDefinitions(
      selected.selectedItems,
      new Set()
    );
    const bindings = [...definitions].flatMap(([owner, definition]) =>
      (definition.slotBindings ?? []).map((binding) => ({ ...binding, owner }))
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
    return output;
  });

for (const auth of ["clerk", "workos"]) {
  for (const commerce of [undefined, "shopify", "commercetools"]) {
    for (const flavor of commerce ? ["b2c", "b2b"] : [undefined]) {
      for (const enabled of [false, true]) {
        it.effect(
          `composes customer impersonation ${enabled} in ${auth}/${commerce ?? "cms-only"}/${flavor ?? "host"}`,
          () =>
            Effect.gen(function* () {
              const registry = yield* Effect.promise(
                async () =>
                  await loadRegistry({
                    cwd: root,
                    registryFile: "registry.json",
                  })
              );
              const selected = yield* selectRegistryItems(registry, {
                addOns: enabled ? ["customer-impersonation-admin"] : [],
                providers: commerce
                  ? { auth, cms: "contentstack", commerce }
                  : { auth, cms: "contentstack" },
                recipes:
                  commerce && flavor
                    ? {
                        "commerce.checkout": [
                          commerce === "shopify" ? "hosted" : "custom",
                        ],
                        "commerce.purchasing": [flavor],
                      }
                    : {},
              });
              const output = yield* composedSources(registry, selected);
              expect({
                adminPermission:
                  output
                    .get("packages/auth-contract/permissions/admin.ts")
                    ?.includes("impersonation.start") ?? false,
                api: output.has(
                  "apps/web/app/api/auth/impersonation/[[...rest]]/route.ts"
                ),
                nativeAdapter: output.has(
                  `packages/auth-${auth}/impersonation.ts`
                ),
                screen: output.has(
                  "apps/admin/app/(workspace)/impersonation/page.tsx"
                ),
                storefrontPermission:
                  output
                    .get("packages/auth-contract/permissions/storefront.ts")
                    ?.includes("impersonation.start") ?? false,
              }).toEqual({
                adminPermission: enabled,
                api: enabled,
                nativeAdapter: enabled,
                screen: enabled,
                storefrontPermission: false,
              });
              if (enabled) {
                expect(
                  output.get("apps/web/app/[locale]/layout.tsx")
                ).toContain("ImpersonationBanner");
                expect(
                  output.get(
                    "apps/web/app/api/auth/impersonation/[[...rest]]/route.ts"
                  )
                ).toContain('configPrefix: "ADMIN"');
              }
              expect(
                composedWebTypeErrors(root, output, auth, commerce)
              ).toEqual([]);
              if (enabled || flavor === "b2b") {
                expect(
                  composedWebTypeErrors(root, output, auth, commerce, "admin")
                ).toEqual([]);
              }
            }).pipe(Effect.provide(NodeServices.layer)),
          { timeout: 120_000 }
        );
      }
    }
  }
}
