import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { loadRegistry } from "shadcn/registry";

import type { Selection } from "../src/model.ts";
import { selectRegistryItems } from "../src/selection.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const select = (selection: Selection) =>
  Effect.promise(
    async () => await loadRegistry({ cwd: root, registryFile: "registry.json" })
  ).pipe(
    Effect.flatMap((registry) => selectRegistryItems(registry, selection))
  );

describe("Payload capability ownership", () => {
  it.effect("installs a standalone CMS without optional runtime code", () =>
    Effect.gen(function* () {
      const selected = yield* select({
        addOns: [],
        providers: { cms: "payload" },
      });
      const files = selected.selectedItems
        .flatMap((item) => item.files ?? [])
        .map((file) => file.target);
      expect(files).toContain("~/packages/cms-payload/lib/page-metadata.ts");
      expect(files).toContain("~/packages/cms-payload/lib/sitemap.ts");
      expect(files).not.toContain("~/packages/cms-payload/search/runtime.ts");
      expect(files).not.toContain(
        "~/packages/cms-payload/components/blocks/product-collection.tsx"
      );
      expect(files).not.toContain("~/packages/cms-payload-brands/plugin.ts");
    })
  );

  it.effect("adds content Search independently of Commerce", () =>
    Effect.gen(function* () {
      const selected = yield* select({
        addOns: [],
        providers: { cms: "payload", search: "algolia" },
      });
      const files = selected.selectedItems
        .flatMap((item) => item.files ?? [])
        .map((file) => file.target);
      expect(files).toContain("~/packages/cms-payload/search/runtime.ts");
      expect(files).toContain("~/packages/cms-payload/cli/search.ts");
      expect(files).toContain("~/packages/search-algolia/content-indexer.ts");
      expect(files).not.toContain(
        "~/packages/cms-payload/components/blocks/product-collection.tsx"
      );
    })
  );

  it.effect(
    "installs brand isolation through its opt-in implementation recipe",
    () =>
      Effect.gen(function* () {
        const selected = yield* select({
          addOns: ["payload-brands"],
          providers: { cms: "payload" },
        });
        expect(selected.selectedItems.map((item) => item.name)).toEqual(
          expect.arrayContaining([
            "cms-payload",
            "cms-payload-brands",
            "cms-payload-brands-runtime",
          ])
        );
        expect(
          selected.selectedItems
            .flatMap((item) => item.files ?? [])
            .map((file) => file.target)
        ).toContain("~/packages/cms-payload-brands/plugin.ts");
      })
  );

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
    "rejects unsupported brand provider combinations: $providers",
    ({ providers, slot, recipes }) =>
      Effect.gen(function* () {
        const failure = yield* select({
          addOns: ["payload-brands"],
          providers,
          recipes,
        }).pipe(Effect.flip);
        expect(failure).toMatchObject({
          code: "PROVIDER_FORBIDDEN",
          details: { slot },
        });
      })
  );
});
