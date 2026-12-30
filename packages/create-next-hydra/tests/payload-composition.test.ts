import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { loadRegistry } from "shadcn/registry";

import { starterLocalization } from "../src/localization.ts";
import type { Selection } from "../src/model.ts";
import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions } from "../src/templates.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const select = (selection: Selection) =>
  Effect.promise(
    async () => await loadRegistry({ cwd: root, registryFile: "registry.json" })
  ).pipe(
    Effect.flatMap((registry) => selectRegistryItems(registry, selection))
  );

describe("Payload capability ownership", () => {
  it.effect.each([
    {
      providers: { cms: "payload", search: "algolia" },
      slot: "search",
      recipes: undefined,
    },
    {
      providers: { cms: "payload", auth: "workos", commerce: "commercetools" },
      slot: "commerce",
      recipes: {
        "commerce.purchasing": ["b2c"],
        "commerce.checkout": ["custom"],
      },
    },
    {
      providers: { cms: "payload", auth: "clerk", commerce: "shopify" },
      slot: "commerce",
      recipes: {
        "commerce.purchasing": ["b2c"],
        "commerce.checkout": ["hosted"],
      },
    },
  ] as const)(
    "checks branded storefront compatibility for $providers",
    ({ providers, slot, recipes }) =>
      Effect.gen(function* () {
        yield* select({ providers, recipes, addOns: [] });
        yield* select({
          providers: { cms: providers.cms },
          addOns: ["payload-brands"],
        });
        const combined = select({
          addOns: ["payload-brands"],
          providers,
          recipes,
        });
        if (slot === "commerce") {
          const selection = yield* combined;
          const definitions = yield* readTemplateDefinitions(
            selection.selectedItems
          );
          const tenants = [...definitions.values()].flatMap(
            (def) => def.starterTenants ?? []
          );
          const { locales, storefronts } = starterLocalization(
            selection.hasCommerce,
            tenants
          );
          expect(new Set(tenants).size).toBeGreaterThan(1);
          for (const tenant of tenants) {
            for (const locale of locales) {
              expect(
                storefronts.filter(
                  (row) =>
                    row.locale === locale && row.tenants?.includes(tenant)
                )
              ).toHaveLength(1);
            }
          }
          return;
        }
        const failure = yield* combined.pipe(Effect.flip);
        expect(failure).toMatchObject({
          code: "PROVIDER_FORBIDDEN",
          details: { slot },
        });
      })
  );
});
