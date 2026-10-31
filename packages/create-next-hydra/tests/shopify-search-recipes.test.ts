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

for (const cms of ["contentstack", "drupal"]) {
  for (const flavor of ["b2c", "b2b"]) {
    it.effect(
      `composes Shopify ${flavor} product indexing with ${cms} content search`,
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const registry = yield* Effect.promise(
            async () =>
              await loadRegistry({ cwd: root, registryFile: "registry.json" })
          );
          const selected = yield* selectRegistryItems(registry, {
            providers: {
              auth: "clerk",
              cms,
              commerce: "shopify",
              search: "algolia",
            },
            addOns: flavor === "b2b" ? ["commerce-shopify-b2b"] : [],
          });
          const names = new Set(selected.selectedItems.map(({ name }) => name));
          const installed = selected.selectedItems
            .flatMap(({ files }) => files ?? [])
            .map(({ target }) => target);
          expect({
            shopify: names.has("search-algolia-shopify"),
            commercetools: names.has("search-algolia-commercetools"),
            shopifyCommand: installed.includes(
              "~/packages/search-algolia/cli/shopify.ts"
            ),
            commercetoolsCommand: installed.includes(
              "~/packages/search-algolia/cli/commerce.ts"
            ),
            commercetoolsFiles: installed.some((target) =>
              target?.includes("connector/commercetools/")
            ),
          }).toEqual({
            shopify: true,
            commercetools: false,
            shopifyCommand: true,
            commercetoolsCommand: false,
            commercetoolsFiles: false,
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
            commerceCommand:
              /createShopifyCommerceSearch\(\s*commerceSearchIndexingSource\s*\)/u.test(
                rendered.get("apps/cli/src/commerce-search.ts") ?? ""
              ),
            strategies: rendered
              .get("packages/search-algolia/composition.ts")
              ?.includes("shopifyProductStrategiesFromEnvironment"),
            availability:
              /withShopifyProductAvailability\(\s*createAlgoliaSearchProviderFromEnvironment/u.test(
                rendered.get("packages/search-algolia/composition.ts") ?? ""
              ),
            contentCommand: rendered
              .get("apps/cli/src/search-command.ts")
              ?.includes("content:"),
            productCommand: rendered
              .get("apps/cli/src/search-command.ts")
              ?.includes("products: commerceSearch"),
            desktopSearch: rendered
              .get("apps/web/app/[locale]/layout.tsx")
              ?.includes("<ProductSearch />"),
            mobileSearch: rendered
              .get("apps/web/app/[locale]/layout.tsx")
              ?.includes("<MobileProductSearch />"),
          }).toEqual({
            commerceCommand: true,
            strategies: true,
            availability: true,
            contentCommand: true,
            productCommand: true,
            desktopSearch: true,
            mobileSearch: true,
          });
        }).pipe(Effect.provide(NodeServices.layer))
    );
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
        expect(composition).toContain("withShopifyProductAvailability(");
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
