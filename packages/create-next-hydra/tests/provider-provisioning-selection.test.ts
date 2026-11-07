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
              const registry = yield* Effect.promise(() =>
                loadRegistry({ cwd: root, registryFile: "registry.json" })
              );
              const selected = yield* selectRegistryItems(registry, {
                providers: {
                  commerce,
                  auth,
                  cms: "contentstack",
                  ...(withSearch ? { search: "algolia" } : {}),
                },
                addOns:
                  commerce === "shopify" && purchasing === "b2c"
                    ? ["commerce-shopify-customer-accounts"]
                    : [],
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
              expect(names).not.toContain(
                `commerce-${commerce === "shopify" ? "commercetools" : "shopify"}`
              );
            }).pipe(Effect.provide(NodeServices.layer))
        );
      }
    }
  }
}
