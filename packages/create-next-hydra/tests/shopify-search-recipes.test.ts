import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Layer } from "effect";
import { loadRegistry } from "shadcn/registry";

import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";
import { Workspaces } from "../src/workspaces.ts";
import { liveWorkspace } from "./fixtures/live-workspace.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));

for (const auth of ["clerk", "workos"]) {
  for (const cms of ["contentstack", "drupal"]) {
    for (const flavor of ["b2c", "b2b"]) {
      it.effect(
        `composes Shopify ${flavor} product indexing with ${cms} content search and ${auth}`,
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const registry = yield* Effect.promise(
              async () =>
                await loadRegistry({ cwd: root, registryFile: "registry.json" })
            );
            const selected = yield* selectRegistryItems(registry, {
              addOns: [],
              providers: {
                auth,
                cms,
                commerce: "shopify",
                search: "algolia",
              },
              recipes: {
                "commerce.checkout": ["hosted"],
                "commerce.purchasing": [flavor],
              },
            });
            const names = new Set(
              selected.selectedItems.map(({ name }) => name)
            );
            const installed = selected.selectedItems
              .flatMap(({ files }) => files ?? [])
              .map(({ target }) => target);
            expect({
              commercetools: names.has("search-algolia-commercetools"),
              commercetoolsCommand: installed.includes(
                "~/packages/search-algolia/cli/commerce.ts"
              ),
              commercetoolsFiles: installed.some((target) =>
                target?.includes("connector/commercetools/")
              ),
              shopify: names.has("search-algolia-shopify"),
              shopifyCommand: installed.includes(
                "~/packages/search-algolia/cli/shopify.ts"
              ),
            }).toEqual({
              commercetools: false,
              commercetoolsCommand: false,
              commercetoolsFiles: false,
              shopify: true,
              shopifyCommand: true,
            });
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
            const rendered = new Map<string, string>();
            for (const definition of definitions.values()) {
              for (const template of definition.templates ?? []) {
                if (
                  ![
                    "apps/cli/src/commerce-search.ts",
                    "apps/cli/src/search-command.ts",
                    "packages/search-algolia/composition.ts",
                    "packages/search/product-discovery.ts",
                    "apps/web/app/[locale]/layout.tsx",
                  ].includes(template.target)
                ) {
                  continue;
                }
                rendered.set(
                  template.target,
                  yield* renderTemplate(
                    template,
                    bindings.filter(({ target }) => target === template.target),
                    yield* fs.readFileString(`${root}${template.source}`),
                    (file) => fs.readFileString(`${root}${file}`)
                  )
                );
              }
            }
            expect({
              attributes: rendered
                .get("packages/search/product-discovery.ts")
                ?.includes("...productAttributeFacets()"),
              commerceCommand:
                /createShopifyCommerceSearch\(\s*(?:withCompanySearchIndexing\(\s*)?commerceSearchIndexingSource/u.test(
                  rendered.get("apps/cli/src/commerce-search.ts") ?? ""
                ),
              companyPricing:
                (rendered
                  .get("apps/cli/src/commerce-search.ts")
                  ?.includes("withCompanySearchIndexing") ?? false) ===
                (flavor === "b2b"),
              contentCommand: rendered
                .get("apps/cli/src/search-command.ts")
                ?.includes("content:"),
              desktopSearch: rendered
                .get("apps/web/app/[locale]/layout.tsx")
                ?.includes("<ProductSearch />"),
              mobileSearch: rendered
                .get("apps/web/app/[locale]/layout.tsx")
                ?.includes("<MobileProductSearch />"),
              productCommand: rendered
                .get("apps/cli/src/search-command.ts")
                ?.includes("products: commerceSearch"),
              strategies: rendered
                .get("packages/search-algolia/composition.ts")
                ?.includes("shopifyProductStrategiesFromEnvironment"),
            }).toEqual({
              attributes: true,
              commerceCommand: true,
              companyPricing: true,
              contentCommand: true,
              desktopSearch: true,
              mobileSearch: true,
              productCommand: true,
              strategies: true,
            });
          }).pipe(Effect.provide(NodeServices.layer))
      );
    }
  }
}

for (const company of [false, true]) {
  it.live(
    `materializes a complete Shopify search application, company=${company}`,
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const destination = yield* fs.makeTempDirectoryScoped({
          prefix: "shopify-search-",
        });
        const workspace = yield* (yield* Workspaces).fresh({
          destination,
          name: "demo-storefront",
          selection: {
            addOns: company ? ["commerce-shopify-b2b"] : [],
            providers: {
              auth: "clerk",
              cms: "contentstack",
              commerce: "shopify",
              search: "algolia",
            },
          },
          source: { kind: "working-tree", root },
        });
        const report = yield* workspace.materialize({
          environment: "preserve",
          git: "skip",
          install: "skip",
        });
        expect(report.files).toContain(
          "packages/search-algolia/connector/shopify/transform.ts"
        );
        expect(report.files).toContain(
          "packages/commerce-shopify/company/purchasing-policy-bindings.ts"
        );
        const source = yield* fs.readFileString(
          `${destination}/apps/cli/src/commerce-search.ts`
        );
        expect(source).toContain("@repo/search-provider/cli/shopify");
        const composition = yield* fs.readFileString(
          `${destination}/packages/search-algolia/composition.ts`
        );
        expect(composition).toContain(
          "shopifyProductStrategiesFromEnvironment"
        );
        expect(
          yield* fs.exists(
            `${destination}/packages/search-algolia/connector/commercetools/generated-product.ts`
          )
        ).toBeFalsy();
      }).pipe(
        Effect.provide(
          liveWorkspace.pipe(Layer.provideMerge(NodeServices.layer))
        )
      ),
    { timeout: 120_000 }
  );
}

for (const flavor of ["b2c", "b2b"]) {
  it.effect(
    `keeps commercetools ${flavor} pricing implementation independent of Shopify`,
    () =>
      Effect.gen(function* () {
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const selected = yield* selectRegistryItems(registry, {
          addOns: [],
          providers: {
            auth: "workos",
            cms: "contentstack",
            commerce: "commercetools",
            search: "algolia",
          },
          recipes: {
            "commerce.checkout": ["custom"],
            "commerce.purchasing": [flavor],
          },
        });
        const installed = selected.selectedItems
          .flatMap(({ files }) => files ?? [])
          .map(({ target }) => target);
        expect(installed).toContain(
          "~/packages/search-algolia/connector/commercetools/transform.ts"
        );
        expect(installed).toContain(
          "~/packages/search-algolia/connector/commercetools/company-pricing.test.ts"
        );
        expect(installed).toContain(
          "~/packages/commerce-commercetools/company/purchasing-policy-bindings.ts"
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
        const fs = yield* FileSystem.FileSystem;
        const discovery = [...definitions.values()]
          .flatMap((definition) => definition.templates ?? [])
          .find(
            (template) =>
              template.target === "packages/search/product-discovery.ts"
          );
        if (!discovery) {
          throw new Error("Missing Product discovery composition");
        }
        const rendered = yield* renderTemplate(
          discovery,
          bindings.filter(({ target }) => target === discovery.target),
          yield* fs.readFileString(`${root}${discovery.source}`),
          (file) => fs.readFileString(`${root}${file}`)
        );
        expect({
          attributes: rendered.includes("...productAttributeFacets()"),
          shopify: installed.some((target) =>
            target?.includes("connector/shopify/")
          ),
        }).toEqual({ attributes: true, shopify: false });
      }).pipe(Effect.provide(NodeServices.layer))
  );
}
