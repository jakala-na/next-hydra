import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
for (const auth of ["clerk", "workos"]) {
  it.effect(
    `adds the ${auth} API to a guest web storefront without browser OAuth routes`,
    () =>
      Effect.gen(function* () {
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const selected = yield* selectRegistryItems(registry, {
          addOns: ["commerce-shopify-api"],
          providers: { auth, cms: "contentstack", commerce: "shopify" },
        });
        const names = selected.selectedItems.map((item) => item.name);
        expect(names).toEqual(
          expect.arrayContaining([
            "commerce-shopify-api",
            "commerce-shopify-b2c",
            `auth-${auth}-shopify`,
          ])
        );
        expect(names).not.toContain("commerce-shopify-customer-routes");
        expect(names).not.toContain(`auth-${auth}-shopify-sign-out`);
        const definitions = yield* readTemplateDefinitions(
          selected.selectedItems,
          new Set()
        );
        const targets = [...definitions.values()].flatMap(
          (definition) =>
            definition.templates?.map((template) => template.target) ?? []
        );
        expect(
          targets.filter((target) => target.startsWith("apps/web/app/account/"))
        ).toEqual([]);
        expect(targets).toContain(
          "apps/web/app/api/commerce/[[...rest]]/route.ts"
        );
      })
  );

  for (const mode of ["b2c", "b2b"]) {
    it.effect(
      `installs the optional Shopify HTTP API with ${auth} ${mode} without custom checkout`,
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const registry = yield* Effect.promise(
            async () =>
              await loadRegistry({ cwd: root, registryFile: "registry.json" })
          );
          const selected = yield* selectRegistryItems(registry, {
            addOns: [
              "commerce-shopify-api",
              mode === "b2b"
                ? "commerce-shopify-b2b"
                : "commerce-shopify-customer-accounts",
            ],
            providers: { auth, cms: "contentstack", commerce: "shopify" },
          });
          const names = selected.selectedItems.map((item) => item.name);
          expect(names).toEqual(
            expect.arrayContaining([
              "commerce-shopify-api",
              `auth-${auth}-shopify-sign-out`,
            ])
          );
          const excluded = new Set([
            "commerce-checkout",
            "commerce-checkout-api",
            "payments-stripe",
            "commerce-admin",
            "commerce-registration-api",
            ...(mode === "b2c" ? ["company-registration"] : []),
          ]);
          expect(names.filter((name) => excluded.has(name))).toEqual([]);
          const definitions = yield* readTemplateDefinitions(
            selected.selectedItems,
            new Set()
          );
          const api = definitions.get("commerce-shopify-api");
          const signOut = definitions.get(`auth-${auth}-shopify-sign-out`);
          expect({
            signOut: [
              ...new Set(
                signOut?.slotBindings?.map((binding) => binding.target)
              ),
            ],
            admin: [...definitions.values()]
              .flatMap(
                (definition) =>
                  definition.templates?.map((template) => template.target) ?? []
              )
              .filter(
                (target) =>
                  target.startsWith("apps/admin/") && target.includes("sign")
              ),
            api: api?.templates?.map((template) => template.target),
          }).toEqual({
            admin: [],
            api: [
              "apps/web/app/api/commerce/[[...rest]]/route.ts",
              "apps/web/app/api/commerce/openapi.json/route.ts",
            ],
            signOut: [
              auth === "clerk"
                ? "apps/web/app/[locale]/sign-out/page.tsx"
                : "apps/web/app/api/auth/signout/route.ts",
            ],
          });
          const runtimeOwner =
            mode === "b2b"
              ? "commerce-shopify-b2b"
              : "commerce-shopify-customer-accounts";
          const runtime = definitions
            .get(runtimeOwner)
            ?.templates?.find(
              (template) => template.target === "apps/web/lib/app-runtime.ts"
            );
          if (!runtime) {
            return yield* Effect.die(
              new Error("Missing selected application runtime")
            );
          }
          const source = yield* fs.readFileString(`${root}${runtime.source}`);
          const rendered = yield* renderTemplate(runtime, [], source);
          expect(rendered).toContain(
            `export const purchasingMode = "${mode}" as const;`
          );
          const targets = selected.selectedItems.flatMap(
            (item) => item.files?.map((file) => file.target) ?? []
          );
          expect(targets).toEqual(
            expect.arrayContaining([
              `~/packages/auth-${auth}/users.ts`,
              "~/packages/commerce-core/http/cart-api.ts",
              "~/packages/commerce-shopify/http/runtime.ts",
            ])
          );
        }).pipe(Effect.provide(NodeServices.layer))
    );
  }
}
it.effect(
  "does not install the HTTP API into an ordinary guest storefront",
  () =>
    Effect.gen(function* () {
      const registry = yield* Effect.promise(
        async () =>
          await loadRegistry({ cwd: root, registryFile: "registry.json" })
      );
      const selected = yield* selectRegistryItems(registry, {
        addOns: [],
        providers: { auth: "clerk", cms: "contentstack", commerce: "shopify" },
      });
      const targets = selected.selectedItems.flatMap(
        (item) => item.files?.map((file) => file.target) ?? []
      );
      expect(targets).not.toContain(
        "~/packages/commerce-shopify/http/runtime.ts"
      );
    })
);
