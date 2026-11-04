import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";
import { sourcePackageClosure } from "./fixtures/source-package-closure.ts";

const decodeDependencies = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      dependencies: Schema.optional(
        Schema.Record(Schema.String, Schema.String)
      ),
      devDependencies: Schema.optional(
        Schema.Record(Schema.String, Schema.String)
      ),
    })
  )
);

const root = fileURLToPath(new URL("../../../", import.meta.url));
const companyRecipe = "commerce-registration-company-web";
const customerRecipe = "commerce-registration-personal-web";
const blendedRecipe = "commerce-registration-blended-web";
const companyRoute = "apps/web/app/[locale]/register/page.tsx";
const customerRoute = "apps/web/app/[locale]/register/personal/page.tsx";

const renderRegistrationRecipes = (recipes: readonly string[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const registry = yield* Effect.promise(
      async () =>
        await loadRegistry({ cwd: root, registryFile: "registry.json" })
    );
    const items = registry.items.filter((item) => recipes.includes(item.name));
    expect(items).toHaveLength(recipes.length);
    const definitions = yield* readTemplateDefinitions(items, new Set());
    const bindings = [...definitions].flatMap(([owner, definition]) =>
      (definition.slotBindings ?? []).map((binding) => ({ ...binding, owner }))
    );
    const output = new Map<string, string>();
    for (const definition of definitions.values()) {
      for (const template of definition.templates ?? []) {
        const source = yield* fs.readFileString(`${root}/${template.source}`);
        output.set(
          template.target,
          yield* renderTemplate(
            template,
            bindings.filter((binding) => binding.target === template.target),
            source
          )
        );
      }
    }
    return output;
  });

it.effect(
  "the company registration recipe renders its own route without a personal-registration link",
  () =>
    Effect.gen(function* () {
      const output = yield* renderRegistrationRecipes([companyRecipe]);
      const page = output.get(companyRoute);
      expect(page).toContain("CompanyRegistrationPage({");
      expect(page).toContain('from "@repo/company-registration/registration"');
      expect(page).toContain("submit: submitRegistration");
      expect(page).not.toMatch(
        /@\/components\/registration|CustomerRegistration|footer:/u
      );
      expect(output.has(customerRoute)).toBeFalsy();
    }).pipe(Effect.provide(NodeServices.layer))
);

it.effect(
  "the personal registration recipe renders its own route without company-registration wiring",
  () =>
    Effect.gen(function* () {
      const output = yield* renderRegistrationRecipes([customerRecipe]);
      const page = output.get(customerRoute);
      expect(page).toContain("CustomerRegistrationPage({");
      expect(page).toContain('from "@repo/commerce-b2c/registration"');
      expect(page).toContain("readSession: withAuth");
      expect(page).not.toMatch(
        /@\/components\/registration|CompanyRegistration|footer:/u
      );
      expect(output.has(companyRoute)).toBeFalsy();
    }).pipe(Effect.provide(NodeServices.layer))
);

it.effect(
  "the blended recipe adds navigation between the two domain-owned registration pages",
  () =>
    Effect.gen(function* () {
      const output = yield* renderRegistrationRecipes([
        companyRecipe,
        customerRecipe,
        blendedRecipe,
      ]);
      expect(output.get(companyRoute)).toContain(
        "footer: <CustomerRegistrationLink />"
      );
      expect(output.get(customerRoute)).toContain(
        "footer: <CompanyRegistrationLink />"
      );
    }).pipe(Effect.provide(NodeServices.layer))
);

it.effect(
  "the default commercetools assembly selects both registration recipes",
  () =>
    Effect.gen(function* () {
      const registry = yield* Effect.promise(
        async () =>
          await loadRegistry({ cwd: root, registryFile: "registry.json" })
      );
      const selection = yield* selectRegistryItems(registry, {
        providers: {
          auth: "workos",
          cms: "contentstack",
          commerce: "commercetools",
        },
        addOns: [],
      });
      const names = selection.selectedItems.map((item) => item.name);
      expect(names).toEqual(
        expect.arrayContaining([
          companyRecipe,
          customerRecipe,
          blendedRecipe,
          "company-registration",
        ])
      );
      const targets = selection.selectedItems.flatMap((item) =>
        (item.files ?? []).flatMap((file) => (file.target ? [file.target] : []))
      );
      expect(targets).toEqual(
        expect.arrayContaining([
          "~/packages/commerce-b2c/registration/actions.ts",
          "~/packages/commerce-b2c/customer-account/actions.ts",
          "~/packages/commerce-b2c/commerce-context/purchasing-context.ts",
        ])
      );
      expect(
        targets.filter((target) =>
          /^~\/apps\/(?:api|web)\/(?:lib\/(?:personal-account-|purchasing-context)|components\/registration\/)/u.test(
            target
          )
        )
      ).toEqual([]);
    })
);

for (const commerce of ["shopify", "commercetools"]) {
  for (const auth of ["clerk", "workos"]) {
    for (const flavor of ["b2b", "b2c"]) {
      it.effect(
        `selects registration persistence in ${auth}/${commerce}/${flavor}`,
        () =>
          Effect.gen(function* () {
            const registry = yield* Effect.promise(
              async () =>
                await loadRegistry({ cwd: root, registryFile: "registry.json" })
            );
            const selection = yield* selectRegistryItems(registry, {
              providers: { auth, commerce, cms: "contentstack" },
              addOns: [],
              recipes: {
                "commerce.purchasing": [flavor],
                "commerce.checkout": [
                  commerce === "shopify" ? "hosted" : "custom",
                ],
              },
            });
            const closure = yield* sourcePackageClosure(
              root,
              registry,
              selection
            );
            const postgres = commerce === "shopify" && flavor === "b2b";
            expect(
              selection.selectedItems.some(
                ({ name }) => name === "company-registration-postgres"
              )
            ).toBe(postgres);
            expect(
              closure.sources.has(
                "packages/company-registration/postgres/registrations.ts"
              )
            ).toBe(postgres);

            const manifest = closure.manifests.get(
              "packages/company-registration/package.json"
            );
            if (flavor === "b2b") {
              expect(manifest).toBeDefined();
              const dependencies = decodeDependencies(
                new TextDecoder().decode(manifest!.content)
              );
              expect(
                dependencies.dependencies?.["@repo/db"] === "workspace:*"
              ).toBe(postgres);
              const shared = closure.manifests.get("packages/db/package.json");
              expect(shared !== undefined).toBe(postgres);
              if (shared) {
                const database = decodeDependencies(
                  new TextDecoder().decode(shared.content)
                );
                expect(database.dependencies?.["drizzle-orm"]).toBe(
                  "1.0.0-rc.5"
                );
                expect(database.dependencies?.["@effect/sql-pg"]).toBe("4.0.6");
                expect(database.devDependencies?.["drizzle-kit"]).toBe(
                  "1.0.0-rc.5"
                );
                const descriptor = closure.sources.get(
                  "packages/db/schemas/company-registration.json"
                );
                expect(descriptor).toBeDefined();
                const targets = new Set(
                  selection.selectedItems.flatMap((item) =>
                    (item.files ?? []).map((file) =>
                      file.target?.replace(/^~\//u, "")
                    )
                  )
                );
                for (const target of [
                  "packages/db/migrations/20261103225256_company-registration_initial/migration.sql",
                  "packages/company-registration/postgres/migrations/20261103225256_company-registration_initial/snapshot.json",
                  "packages/company-registration/postgres/schema.ts",
                ]) {
                  expect(targets.has(target), target).toBe(true);
                }
              }
            }
          }).pipe(Effect.provide(NodeServices.layer))
      );
    }
  }
}
