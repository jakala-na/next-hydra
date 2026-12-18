import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions } from "../src/templates.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
for (const commerce of ["shopify", "commercetools"] as const) {
  for (const auth of ["clerk", "workos"] as const) {
    for (const purchasing of ["b2b", "b2c"] as const) {
      for (const withSearch of [true, false]) {
        it.effect(
          `resolves the standard stack as ${commerce}/${auth}/${purchasing}/search=${withSearch}`,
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
                providers: {
                  commerce,
                  auth,
                  cms: "contentstack",
                  ...(withSearch ? { search: "algolia" } : {}),
                },
                addOns: [],
                recipes: {
                  "commerce.purchasing": [purchasing],
                  "commerce.checkout": [
                    commerce === "shopify" ? "hosted" : "custom",
                  ],
                  ...(purchasing === "b2b"
                    ? {
                        "administration.host": [
                          commerce === "shopify" ? "admin" : "merchant-center",
                        ],
                      }
                    : {}),
                },
              });
              const names = selected.selectedItems.map((item) => item.name);
              expect(names.includes("search-algolia")).toBe(withSearch);
              expect(names).toContain(`commerce-${commerce}`);
              expect(names).toContain(`auth-${auth}`);
              if (commerce === "shopify") {
                expect(names).toContain("commerce-shopify-customer-routes");
                expect(names).toContain(`auth-${auth}-shopify`);
                expect(names).toContain(
                  purchasing === "b2c"
                    ? "commerce-shopify-authenticated-b2c-web"
                    : "commerce-shopify-b2b-web"
                );
              }
              expect(names).not.toContain("commerce-checkout-http");
              expect(names).not.toContain(
                `commerce-${commerce === "shopify" ? "commercetools" : "shopify"}`
              );
            }).pipe(Effect.provide(NodeServices.layer))
        );
      }
    }
  }
}

for (const [commerce, checkout, addOn, path] of [
  ["shopify", "hosted", "commerce-shopify-api", "commerce"],
  ["commercetools", "hosted", "commerce-commercetools-api", "commerce"],
  ["commercetools", "custom", "commerce-commercetools-api", "commerce"],
  [
    "commercetools",
    "custom",
    "commerce-commercetools-checkout-api",
    "checkout",
  ],
  [
    "commercetools",
    "custom",
    "commerce-fulfillment-api",
    "commerce/fulfillment",
  ],
  [
    "commercetools",
    "custom",
    "commerce-fulfillment-admin",
    "commerce/fulfillment",
  ],
] as const) {
  it.effect(`mounts ${addOn} in the API app for ${checkout} checkout`, () =>
    Effect.gen(function* () {
      const registry = yield* Effect.promise(
        async () =>
          await loadRegistry({ cwd: root, registryFile: "registry.json" })
      );
      const selection = yield* selectRegistryItems(registry, {
        addOns: [addOn],
        providers: { auth: "clerk", cms: "drupal", commerce },
        recipes: {
          "commerce.checkout": [checkout],
          "commerce.purchasing": ["b2c"],
        },
      });
      const definitions = yield* readTemplateDefinitions(
        selection.selectedItems
      );
      const targets = [...definitions.values()].flatMap(({ templates }) =>
        (templates ?? []).map(({ target }) => target)
      );
      expect(selection.selectedItems.map(({ name }) => name)).toContain(
        "commerce-api-base"
      );
      expect(targets).toContain(
        `apps/api/app/api/${path}/[[...rest]]/route.ts`
      );
      const credentials = [...definitions.values()].flatMap(
        ({ slotBindings }) =>
          (slotBindings ?? [])
            .filter(({ target }) => target === "apps/api/.env.example")
            .map((binding) => binding.export)
      );
      expect(credentials).toEqual(
        expect.arrayContaining(
          commerce === "shopify" ? ["storefront", "shopifyAdmin"] : ["commerce"]
        )
      );
      if (path === "checkout") {
        expect(credentials).toContain("payments");
      }
      if (path !== "commerce/fulfillment") {
        expect(targets).toContain(
          `apps/api/app/api/${path}/openapi.json/route.ts`
        );
      }
    })
  );
}
