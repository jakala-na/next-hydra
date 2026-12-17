import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";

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

it.effect("selects one checkout HTTP contribution for either route mount", () =>
  Effect.gen(function* () {
    const registry = yield* Effect.promise(
      async () =>
        await loadRegistry({ cwd: root, registryFile: "registry.json" })
    );
    const providers = {
      auth: "workos",
      cms: "contentstack",
      commerce: "commercetools",
    };
    const storefront = yield* selectRegistryItems(registry, {
      providers,
      addOns: ["commerce-commercetools-checkout-api"],
      recipes: {
        "commerce.purchasing": ["b2c"],
        "commerce.checkout": ["custom"],
      },
    });
    const legacy = yield* selectRegistryItems(registry, {
      providers,
      addOns: [],
    });
    const webNames = storefront.selectedItems.map(({ name }) => name);
    const legacyNames = legacy.selectedItems.map(({ name }) => name);

    expect(webNames).toContain("commerce-commercetools-checkout-api");
    expect(webNames).not.toContain("commerce-checkout-api");
    expect(legacyNames).toContain("commerce-commercetools-checkout-api");
    expect(legacyNames).toContain("commerce-checkout-api");
    for (const names of [webNames, legacyNames]) {
      expect(
        names.filter((name) => name === "commerce-checkout-http")
      ).toHaveLength(1);
    }
  }).pipe(Effect.provide(NodeServices.layer))
);
