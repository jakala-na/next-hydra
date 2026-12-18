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
          `resolves the stack as ${commerce}/${auth}/${purchasing}/search=${withSearch}`,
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
              const definitions = yield* readTemplateDefinitions(
                selected.selectedItems
              );
              const bindings = [...definitions.values()].flatMap(
                ({ slotBindings }) => slotBindings ?? []
              );
              for (const [namespace, layer, contract] of [
                [
                  "storefront",
                  "registrationSubmission",
                  "RegistrationSubmissionApi",
                ],
                ["admin", "registrationReview", "RegistrationReviewApi"],
              ] as const) {
                const contributions = bindings
                  .filter(
                    ({ target }) =>
                      target ===
                        `apps/api/app/api/${namespace}/[[...rest]]/route.ts` ||
                      target === `apps/api/lib/${namespace}-api.ts`
                  )
                  .map((binding) => binding.export);
                expect(new Set(contributions)).toEqual(
                  new Set(purchasing === "b2b" ? [layer, contract] : [])
                );
              }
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

for (const [commerce, checkout, addOn, namespace] of [
  ["shopify", "hosted", "commerce-storefront-api", "storefront"],
  ["commercetools", "hosted", "commerce-storefront-api", "storefront"],
  ["commercetools", "custom", "commerce-storefront-api", "storefront"],
  ["commercetools", "custom", "commerce-fulfillment-api", "admin"],
  ["commercetools", "custom", "commerce-fulfillment-admin", "admin"],
] as const) {
  it.effect(`mounts ${addOn} for ${commerce} with ${checkout} checkout`, () =>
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
      const rootPath = `apps/api/app/api/${namespace}`;
      expect(
        targets.filter((path) => path.startsWith("apps/api/app/api/"))
      ).toEqual(
        expect.arrayContaining([
          `${rootPath}/[[...rest]]/route.ts`,
          `${rootPath}/openapi.json/route.ts`,
        ])
      );
      const customCheckout =
        namespace === "storefront" && checkout === "custom";
      expect(targets.includes("apps/api/lib/storefront-checkout.ts")).toBe(
        customCheckout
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
      expect(credentials.includes("payments")).toBe(customCheckout);
    })
  );
}
