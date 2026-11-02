import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";
import { composedWebTypeErrors } from "./fixtures/composed-web-types.ts";
import { sourcePackageClosure } from "./fixtures/source-package-closure.ts";

const decodeManifest = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({ dependencies: Schema.Record(Schema.String, Schema.String) })
  )
);

const root = fileURLToPath(new URL("../../../", import.meta.url));
for (const auth of ["clerk", "workos"]) {
  for (const commerce of [undefined, "shopify", "commercetools"]) {
    for (const flavor of commerce ? ["b2c", "b2b"] : [undefined]) {
      it.effect(
        `composes Admin host and owned screens in ${auth}/${commerce ?? "cms-only"}/${flavor ?? "host"}`,
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const registry = yield* Effect.promise(
              async () =>
                await loadRegistry({ cwd: root, registryFile: "registry.json" })
            );
            const selected = yield* selectRegistryItems(registry, {
              addOns: ["admin-app"],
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
            const closure = yield* sourcePackageClosure(
              root,
              registry,
              selected
            );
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
            const adminManifest = decodeManifest(
              new TextDecoder().decode(
                closure.manifests.get("apps/admin/package.json")?.content
              )
            );
            expect(
              Boolean(adminManifest.dependencies["@repo/company-registration"])
            ).toBe(flavor === "b2b");
            const screen =
              "apps/admin/app/(workspace)/registration-approvals/page.tsx";
            expect({
              authRoutes: [...output.keys()].some((path) =>
                path.startsWith("apps/admin/app/sign-in/")
              ),
              registrationChecks: output
                .get("apps/admin/lib/registration-auth.ts")
                ?.includes("hasRegistrationPermission"),
              registrationScreen: output.has(screen),
              signInHost: output
                .get("apps/admin/app/(workspace)/layout.tsx")
                ?.includes("requireAdminSession()"),
            }).toEqual({
              authRoutes: true,
              registrationChecks: flavor === "b2b" ? true : undefined,
              registrationScreen: flavor === "b2b",
              signInHost: true,
            });
            const registrationDeclared = output
              .get("packages/auth-contract/permissions/admin.ts")
              ?.includes("registration.read");
            expect(registrationDeclared).toBe(flavor === "b2b");
            expect(
              composedWebTypeErrors(
                root,
                output,
                auth,
                commerce ?? "commercetools",
                "admin"
              )
            ).toEqual([]);
          }).pipe(Effect.provide(NodeServices.layer)),
        { timeout: 120_000 }
      );
    }
  }
}
