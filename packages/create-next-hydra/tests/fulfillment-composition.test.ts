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
  for (const commerce of ["shopify", "commercetools"]) {
    for (const flavor of ["b2c", "b2b"]) {
      for (const checkout of commerce === "commercetools" && flavor === "b2c"
        ? ["custom", "hosted"]
        : [commerce === "shopify" ? "hosted" : "custom"]) {
        for (const feature of commerce === "commercetools"
          ? ["none", "api", "admin"]
          : ["none"]) {
          it.effect(
            `composes fulfillment ${feature} in ${auth}/${commerce}/${flavor}/${checkout}`,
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
                  addOns:
                    feature === "none"
                      ? []
                      : [`commerce-fulfillment-${feature}`],
                  providers: { auth, cms: "contentstack", commerce },
                  recipes: {
                    "commerce.checkout": [checkout],
                    "commerce.purchasing": [flavor],
                  },
                });
                const output = yield* composedSources(registry, selected);
                const enabled = feature !== "none";
                const screen = feature === "admin";
                expect({
                  adminPermissions:
                    output
                      .get("packages/auth-contract/permissions/admin.ts")
                      ?.includes("fulfillment.read") ?? false,
                  api: output.has(
                    "apps/web/app/api/commerce/fulfillment/[[...rest]]/route.ts"
                  ),
                  formTests: output.has(
                    "packages/commerce-core/fulfillment/admin/actions.test.ts"
                  ),
                  providerTests: output.has(
                    "packages/commerce-commercetools/fulfillment/fulfillment.test.ts"
                  ),
                  screen: output.has(
                    "apps/admin/app/(workspace)/fulfillment/page.tsx"
                  ),
                  storefrontPermissions:
                    output
                      .get("packages/auth-contract/permissions/storefront.ts")
                      ?.includes("fulfillment.read") ?? false,
                }).toEqual({
                  adminPermissions: screen,
                  api: enabled,
                  formTests: screen,
                  providerTests: enabled,
                  screen,
                  storefrontPermissions: false,
                });
                expect(
                  composedWebTypeErrors(root, output, auth, commerce)
                ).toEqual([]);
                if (screen || flavor === "b2b") {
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
}

it.effect(
  "composes native fulfillment with a host-supplied authentication route",
  () =>
    Effect.gen(function* () {
      const catalog = yield* Effect.promise(
        async () =>
          await loadRegistry({ cwd: root, registryFile: "registry.json" })
      );
      const registry = {
        ...catalog,
        items: [
          ...catalog.items,
          {
            meta: {
              nextHydra: {
                id: "test/fulfillment-host",
                kind: "add-on",
              },
            },
            name: "test-fulfillment-host",
            registryDependencies: [
              "commerce-commercetools-fulfillment",
              "commerce-fulfillment-http",
            ],
            type: "registry:item" as const,
          },
        ],
      };
      const selected = yield* selectRegistryItems(registry, {
        addOns: ["test-fulfillment-host"],
        providers: {
          auth: "clerk",
          cms: "contentstack",
          commerce: "commercetools",
        },
        recipes: {
          "commerce.checkout": ["custom"],
          "commerce.purchasing": ["b2c"],
        },
      });
      const output = yield* composedSources(registry, selected);
      const route =
        "apps/web/app/api/commerce/fulfillment/[[...rest]]/route.ts";
      expect(
        output.has("packages/commerce-commercetools/fulfillment/index.ts")
      ).toBeTruthy();
      expect(
        output.has("packages/commerce-core/fulfillment/http.ts")
      ).toBeTruthy();
      expect(output.has(route)).toBeFalsy();
      // A host owns its verifier. This compile fixture rejects credentials;
      // it does not stand in for a Merchant Center implementation.
      output.set(
        route,
        `
        import { Effect, Layer } from "effect";
        import { FulfillmentAuthentication, FulfillmentAuthenticationFailure } from "@repo/commerce-core/fulfillment/authentication";
        import { makeFulfillmentHttpHandler } from "@repo/commerce-core/fulfillment/http";
        import { commercetoolsFulfillmentLayer } from "@repo/commerce-provider/fulfillment";
        const route = makeFulfillmentHttpHandler({
          authentication: Layer.succeed(FulfillmentAuthentication, FulfillmentAuthentication.of({
            authenticate: () => Effect.fail(new FulfillmentAuthenticationFailure({ reason: "unauthorized" })),
          })),
          basePath: "/api/commerce/fulfillment",
          fulfillment: commercetoolsFulfillmentLayer,
        });
        export const GET = route.handler;
        export const POST = route.handler;
      `
      );
      expect(composedWebTypeErrors(root, output, "clerk")).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  { timeout: 120_000 }
);
