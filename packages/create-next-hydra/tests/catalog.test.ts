import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Array as EffectArray, Effect, FileSystem, Redacted } from "effect";
import { CliError } from "effect/cli";
import { loadRegistry } from "shadcn/registry";
import type { RegistryItem } from "shadcn/schema";

import { describeCatalog, renderCatalog } from "../src/catalog-command.ts";
import { cliDiagnostic } from "../src/cli-diagnostics.ts";
import {
  DependencyInstallationFailed,
  MaterializationFailed,
  SourceAcquisitionFailed,
} from "../src/errors.ts";
import type { Selection } from "../src/model.ts";
import {
  recipeReferences,
  registryIndex,
  selectRegistryItems,
} from "../src/selection.ts";
import { readSetupReceipt, writeSetupReceipt } from "../src/setup-receipt.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const registry = () =>
  Effect.promise(
    async () => await loadRegistry({ cwd: root, registryFile: "registry.json" })
  );

const contentfulHomepages = (items: readonly RegistryItem[]) =>
  items.flatMap((item) =>
    (item.files ?? [])
      .filter(
        (file) => file.target === "~/packages/cms-contentful/recipe/homepage.ts"
      )
      .map((file) => file.path)
  );

const compatibility = (group?: {
  readonly choices: readonly {
    readonly compatible?: boolean;
    readonly value: string;
  }[];
}) =>
  Object.fromEntries(
    (group?.choices ?? []).map(({ compatible, value }) => [value, compatible])
  );

const storageOwner = (name: string, recipes: string[]) => ({
  name,
  type: "registry:item" as const,
  meta: {
    nextHydra: {
      id: `demo/add-on/${name}`,
      kind: "add-on",
      compatibility: { requiresCapabilities: ["storage"] },
      recipeGroups: [
        {
          id: `${name}.storage`,
          title: "Storage",
          min: 1,
          max: 1,
          order: 1,
          choices: recipes.map((recipe) => ({
            title: recipe,
            recipe,
            value: recipe,
          })),
        },
      ],
    },
  },
});

const nativeStoragePaths = (
  report: Effect.Success<ReturnType<typeof describeCatalog>>
) =>
  report.catalog.capabilities?.flatMap(({ options }) =>
    options
      .filter(({ recipe }) => recipe === "demo/recipe/native")
      .map(({ when }) => when)
  );

describe("Composition catalog", () => {
  it.effect(
    "keeps first-party selection IDs and capability references in their declared namespaces",
    () =>
      Effect.gen(function* () {
        const { namespace, metadataByName } = yield* registryIndex(
          yield* registry()
        );
        const definitions = [...metadataByName.values()];
        const ids = new Map(definitions.map((item) => [item.id, item.kind]));
        const capabilities = new Set(
          definitions.flatMap((item) => item.compatibility?.provides ?? [])
        );
        const issues: string[] = [];
        for (const item of definitions) {
          const category = item.kind === "provider" ? item.slot : item.kind;
          if (!item.id.startsWith(`${namespace}/${category}/`)) {
            issues.push(`${item.kind} has unexpected ID ${item.id}`);
          }
          const check = (references: readonly string[] = [], kind?: string) => {
            for (const id of references) {
              if (!ids.has(id) || (kind && ids.get(id) !== kind)) {
                issues.push(
                  `${item.id} refers to unknown ${kind ?? "selection"} ${id}`
                );
              }
            }
          };
          check(item.compatibility?.requires);
          check(item.compatibility?.conflicts);
          for (const condition of item.conditionalDependencies ?? []) {
            check(condition.recipeIds, "recipe");
            check(condition.providerIds, "provider");
            check(condition.addOnIds, "add-on");
            check(condition.excludeAddOns, "add-on");
          }
          for (const id of item.compatibility?.requiresCapabilities ?? []) {
            if (!capabilities.has(id)) {
              issues.push(`${item.id} requires unknown capability ${id}`);
            }
          }
        }
        expect(
          [...capabilities].filter(
            (id) => !id.startsWith(`${namespace}/capability/`)
          )
        ).toEqual([]);
        expect(issues).toEqual([]);
      })
  );

  it.effect(
    "composes shopping-list storage per provider and policy per purchasing choice",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        for (const commerce of ["shopify", "commercetools"]) {
          const providers = { auth: "clerk", cms: "contentful", commerce };
          const addOns = ["commerce-shopping-lists"];
          const missing = yield* selectRegistryItems(source, {
            providers,
            addOns,
          }).pipe(Effect.flip);
          expect(missing).toMatchObject({
            code: "RECIPE_CARDINALITY",
            details: { group: "commerce.purchasing" },
          });
          for (const buyer of ["b2c", "b2b"]) {
            const recipes = {
              "commerce.checkout": [
                commerce === "shopify" ? "hosted" : "custom",
              ],
              "commerce.purchasing": [buyer],
              ...(buyer === "b2b" ? { "administration.host": ["admin"] } : {}),
            };
            for (const enabled of [true, false]) {
              const { selectedItems } = yield* selectRegistryItems(source, {
                addOns: enabled ? addOns : [],
                providers,
                recipes,
              });
              const active = selectedItems
                .map((i) => i.name)
                .filter((name) => name.includes("shopping-lists"));
              expect(new Set(active)).toEqual(
                new Set(
                  enabled
                    ? [
                        "commerce-shopping-lists",
                        `commerce-${buyer}-shopping-lists-authorization`,
                        `commerce-${commerce}-shopping-lists`,
                        ...(commerce === "shopify"
                          ? ["commerce-shopping-lists-postgres"]
                          : []),
                      ]
                    : []
                )
              );
            }
          }
        }
      })
  );

  it.effect(
    "includes Contentstack Admin and its cache screen with the Contentstack provider",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        const select = (cms: string) =>
          selectRegistryItems(source, {
            addOns: [],
            providers: { cms },
            recipes: {},
          });
        const managed = yield* select("contentstack");
        const contentful = yield* select("contentful");
        expect(managed.selectedItems.map((item) => item.name)).toEqual(
          expect.arrayContaining(["cs-admin", "cs-admin-cache"])
        );
        expect(
          managed.selectedItems.flatMap(
            (item) => item.files?.map((file) => file.target) ?? []
          )
        ).toContain("~/apps/web/app/api/cms/invalidate/route.ts");
        expect(contentful.selectedItems.map((item) => item.name)).not.toContain(
          "cs-admin"
        );
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "installs the Contentful webhook and writer only with Algolia",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        const selection = {
          addOns: [],
          providers: { cms: "contentful" },
          recipes: {},
        };
        const editorial = yield* selectRegistryItems(source, selection);
        expect(editorial.selectedItems.map((item) => item.name)).toContain(
          "cms-contentful-editorial"
        );
        expect(contentfulHomepages(editorial.selectedItems)).toEqual([
          "packages/cms-contentful/registry/editorial/recipe/homepage.ts",
        ]);
        const indexed = yield* selectRegistryItems(source, {
          ...selection,
          providers: { ...selection.providers, search: "algolia" },
        });
        for (const name of [
          "cms-contentful-search",
          "search-algolia-content-writer",
        ]) {
          expect(indexed.selectedItems.map((item) => item.name)).toContain(
            name
          );
          expect(
            editorial.selectedItems.map((item) => item.name)
          ).not.toContain(name);
        }
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "adds the Contentful product grid for both commerce providers",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        for (const commerce of ["commercetools", "shopify"]) {
          for (const search of [{}, { search: "algolia" }]) {
            const result = yield* selectRegistryItems(source, {
              addOns: ["commerce-data"],
              providers: {
                auth: "clerk",
                cms: "contentful",
                commerce,
                ...search,
              },
              recipes: {
                "commerce.checkout": [
                  commerce === "shopify" ? "hosted" : "custom",
                ],
                "commerce.purchasing": ["b2c"],
              },
            });
            const selected = result.selectedItems.map((item) => item.name);
            expect(selected.includes("cms-contentful-search")).toBe(
              "search" in search
            );
            expect(selected).toContain("cms-contentful-commerce");
            expect(selected).not.toContain("cms-contentful-editorial");
            expect(contentfulHomepages(result.selectedItems)).toEqual([
              "packages/cms-contentful/recipe/homepage.ts",
            ]);
          }
        }
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "discovers all authored choices and dependency declarations without a selected stack",
    () =>
      Effect.gen(function* () {
        const report = yield* describeCatalog(
          yield* registry(),
          undefined,
          true,
          undefined,
          true
        );
        expect(
          report.catalog.providers.map((provider) => provider.name)
        ).toEqual(
          expect.arrayContaining([
            "cms-contentful",
            "cms-contentstack",
            "cms-drupal",
            "commerce-shopify",
            "commerce-commercetools",
          ])
        );
        expect(
          report.catalog.recipeGroups.some(
            (group) =>
              group.id === "commerce.purchasing" &&
              group.min === 1 &&
              group.max === 1
          )
        ).toBeTruthy();
        expect(
          report.catalog.edges?.some((edge) => edge.kind === "requires")
        ).toBeTruthy();
        expect(renderCatalog(report, true)).toContain("--without <slot>");
        expect(renderCatalog(report, false)).toContain(
          "--recipe commerce.purchasing=b2b"
        );
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect("connects each recipe owner and capability to graph nodes", () =>
    Effect.gen(function* () {
      const source = yield* registry();
      const { catalog } = yield* describeCatalog(
        source,
        undefined,
        true,
        undefined,
        true
      );
      const edges = catalog.edges ?? [];
      const ids = new Set(catalog.nodes?.map((node) => node.id));
      expect(
        edges.filter(({ from, to }) => !ids.has(from) || !ids.has(to))
      ).toEqual([]);
      const index = yield* registryIndex(source);
      const choices = catalog.recipeGroups.flatMap((group) =>
        group.owners.flatMap((from) =>
          group.choices.map(({ value, recipe }) => ({
            from,
            group: group.id,
            value,
            reference: recipe,
            kind: "recipe-choice",
            to: index.metadataFor(recipe)?.id,
          }))
        )
      );
      expect(edges.filter((edge) => edge.kind === "recipe-choice")).toEqual(
        expect.arrayContaining(choices)
      );
      expect(
        catalog.nodes
          ?.filter((node) => node.kind === "capability")
          .map((node) => node.id)
      ).toContain("next-hydra/capability/commerce/shopping-lists/storage");
    })
  );

  it.effect(
    "waits for purchasing before deciding whether to auto-select checkout",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        const preview = (buyer?: string) =>
          describeCatalog(
            source,
            {
              providers: {
                cms: "contentful",
                auth: "clerk",
                commerce: "commercetools",
              },
              recipes: buyer ? { "commerce.purchasing": [buyer] } : {},
              addOns: [],
            },
            true
          );
        const partial = yield* preview();
        expect(partial.context?.selection.recipes).toEqual({});
        expect(
          partial.context?.addOns.find(
            ({ id }) => id === "next-hydra/add-on/customer-impersonation"
          )?.pendingGroups
        ).toEqual(["administration.host"]);
        const checkout = (report: typeof partial) =>
          compatibility(
            report.context?.recipeGroups.find(
              (group) => group.id === "commerce.checkout"
            )
          );
        expect(checkout(partial)).toEqual({ custom: true, hosted: true });
        expect(checkout(yield* preview("b2c"))).toEqual({
          custom: true,
          hosted: true,
        });
        expect((yield* preview("b2b")).context?.automaticChoices).toEqual([
          { group: "commerce.checkout", value: "custom" },
        ]);
      })
  );

  it.effect(
    "shows the choices behind shopping lists before the stack is complete",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        const request = {
          addOns: ["commerce-shopping-lists"],
          providers: { auth: "clerk", cms: "contentful", commerce: "shopify" },
          recipes: {},
        };
        const report = yield* describeCatalog(source, request, true);
        expect(report.catalog.nodes).toBeUndefined();
        const prefix = "next-hydra/recipe/commerce/shopping-lists/";
        const options = report.catalog.capabilities?.flatMap(
          ({ requiredBy, options }) =>
            options.map(({ recipe, when }) => ({ requiredBy, recipe, when }))
        );
        expect(options).toEqual(
          expect.arrayContaining([
            ...["b2b", "b2c"].map((value) => ({
              recipe: prefix + value,
              when: [`--recipe commerce.purchasing=${value}`],
              requiredBy: ["--add-on commerce-shopping-lists"],
            })),
            ...["shopify", "commercetools"].map((value) => ({
              recipe: prefix + value,
              when: [`--commerce ${value}`],
              requiredBy: ["--add-on commerce-shopping-lists"],
            })),
          ])
        );
        expect(report.context?.capabilities).toEqual(
          expect.arrayContaining([
            {
              id: "next-hydra/capability/commerce/shopping-lists/authorization",
              providedBy: [],
              status: "missing",
            },
            {
              id: "next-hydra/capability/commerce/shopping-lists/storage",
              providedBy: [`${prefix}shopify`],
              status: "filled",
            },
          ])
        );
        const completed = yield* describeCatalog(
          source,
          { ...request, recipes: { "commerce.purchasing": ["b2c"] } },
          true
        );
        expect(completed.context).toMatchObject({
          automaticChoices: [{ group: "commerce.checkout", value: "hosted" }],
          capabilities: [
            { status: "filled", providedBy: [`${prefix}b2c`] },
            { status: "filled", providedBy: [`${prefix}shopify`] },
          ],
          selection: { recipes: { "commerce.checkout": ["hosted"] } },
          validation: { valid: true },
        });
        expect(renderCatalog(completed, true)).toContain(
          `--commerce shopify → ${prefix}shopify`
        );
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "previews capability choices for an unselected add-on and detects conflicting suppliers",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        const storage = "next-hydra/capability/commerce/shopping-lists/storage";
        const authorization =
          "next-hydra/capability/commerce/shopping-lists/authorization";
        const providers = {
          cms: "contentful",
          auth: "clerk",
          commerce: "shopify",
        };
        const id = "next-hydra/add-on/commerce-shopping-lists";
        const report = yield* describeCatalog(
          source,
          { providers, addOns: [], recipes: {} },
          true
        );
        expect(report.context?.capabilities).toBeUndefined();
        expect(
          report.context?.addOns.find((addOn) => addOn.id === id)
        ).toMatchObject({
          compatible: true,
          capabilities: [
            { id: authorization, status: "missing" },
            {
              id: storage,
              status: "filled",
              providedBy: ["next-hydra/recipe/commerce/shopping-lists/shopify"],
            },
          ],
        });
        const alternative = "partner/add-on/storage";
        const conflict = yield* describeCatalog(
          {
            ...source,
            items: [
              ...source.items,
              {
                name: "partner-storage",
                type: "registry:item",
                meta: {
                  nextHydra: {
                    kind: "add-on",
                    id: alternative,
                    compatibility: { provides: [storage] },
                  },
                },
              },
            ],
          },
          {
            providers,
            addOns: ["commerce-shopping-lists", "partner:storage"],
            recipes: {
              "commerce.purchasing": ["b2c"],
              "commerce.checkout": ["hosted"],
            },
          },
          true
        );
        expect(
          conflict.catalog.capabilities?.find((entry) => entry.id === storage)
            ?.options
        ).toContainEqual({
          recipe: alternative,
          title: alternative,
          when: ["--add-on partner:storage"],
        });
        expect(
          conflict.context?.capabilities?.find((entry) => entry.id === storage)
        ).toMatchObject({ status: "conflict" });
        expect(conflict.context?.validation.valid).toBeFalsy();
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "resolves shopping lists included in a bundle independently of provider traversal order",
    () =>
      Effect.gen(function* () {
        const original = yield* registry();
        const source = {
          ...original,
          items: [
            ...original.items,
            {
              name: "bundle",
              type: "registry:item" as const,
              registryDependencies: ["commerce-shopping-lists"],
              meta: {
                nextHydra: { kind: "add-on", id: "next-hydra/add-on/bundle" },
              },
            },
          ],
        };
        for (const commerce of ["shopify", "commercetools"]) {
          const request = {
            providers: { cms: "contentful", auth: "clerk", commerce },
            addOns: ["bundle"],
            recipes: {
              "commerce.purchasing": ["b2c"],
              "commerce.checkout": ["hosted"],
            },
          };
          const selected = yield* selectRegistryItems(source, request);
          const { context, catalog } = yield* describeCatalog(
            source,
            request,
            true
          );
          const recipe = `next-hydra/recipe/commerce/shopping-lists/${commerce}`;
          expect(selected.selectedItems.map((item) => item.name)).toContain(
            `commerce-${commerce}-shopping-lists`
          );
          expect(context?.validation).toEqual({ valid: true });
          expect(
            context?.capabilities?.find((entry) =>
              entry.id.endsWith("/storage")
            )?.providedBy
          ).toEqual([recipe]);
          expect(
            catalog.capabilities
              ?.flatMap((entry) => entry.options)
              .find((option) => option.recipe === recipe)?.title
          ).toBe(
            commerce === "shopify"
              ? "Shopify shopping lists in PostgreSQL"
              : "Commercetools native shopping lists"
          );
        }
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "keeps every activation path to a shared supplier and checks pending choices",
    () =>
      Effect.gen(function* () {
        const suppliers = ["local", "native", "invalid"].map((name) => ({
          name,
          type: "registry:item" as const,
          meta: {
            nextHydra: {
              id: `demo/recipe/${name}`,
              kind: "recipe",
              compatibility: {
                provides: ["storage"],
                ...(name === "invalid" && {
                  conflicts: ["demo/add-on/blocked"],
                }),
              },
            },
          },
        }));
        const owners = [
          storageOwner("reports", ["local", "native"]),
          storageOwner("backup", ["native"]),
          storageOwner("blocked", ["invalid"]),
        ];
        const preview = (items: readonly RegistryItem[]) =>
          describeCatalog(
            {
              name: "demo",
              homepage: "",
              items: [
                { name: "app-web", type: "registry:item" },
                ...items,
                ...suppliers,
              ],
            },
            { providers: {}, recipes: {}, addOns: [] },
            true
          );
        const report = yield* preview(owners);
        expect(nativeStoragePaths(report)).toEqual([
          ["--recipe backup.storage=native"],
          ["--recipe reports.storage=native"],
        ]);
        expect(
          nativeStoragePaths(yield* preview(EffectArray.reverse(owners)))
        ).toEqual(nativeStoragePaths(report));
        expect(
          report.context?.addOns.find(({ id }) => id === "demo/add-on/reports")
        ).toMatchObject({
          compatible: true,
          pendingGroups: ["reports.storage"],
          capabilities: [{ id: "storage", status: "missing", providedBy: [] }],
        });
        expect(
          report.context?.addOns.find(({ id }) => id === "demo/add-on/blocked")
        ).toMatchObject({
          compatible: false,
          blockedBy: ["storage"],
        });
      })
  );

  it.effect(
    "previews the sole compatible implementation introduced by a candidate add-on",
    () =>
      Effect.gen(function* () {
        const source = {
          name: "demo",
          homepage: "",
          items: [
            { name: "app-web", type: "registry:item" as const },
            {
              name: "reports",
              type: "registry:item" as const,
              meta: {
                nextHydra: {
                  id: "demo/add-on/reports",
                  kind: "add-on",
                  compatibility: { requiresCapabilities: ["storage"] },
                  recipeGroups: [
                    {
                      id: "reports.storage",
                      title: "Storage",
                      min: 1,
                      max: 1,
                      order: 1,
                      autoSelectSingle: true,
                      choices: [
                        { title: "Native", recipe: "native", value: "native" },
                      ],
                    },
                  ],
                },
              },
            },
            {
              name: "native",
              type: "registry:item" as const,
              meta: {
                nextHydra: {
                  kind: "recipe",
                  id: "demo/recipe/native",
                  compatibility: { provides: ["storage"] },
                },
              },
            },
          ],
        };
        const request = { providers: {}, recipes: {}, addOns: [] };
        const preview = yield* describeCatalog(source, request, true);
        const selected = yield* describeCatalog(
          source,
          { ...request, addOns: ["reports"] },
          true
        );
        expect(selected.context?.validation).toEqual({ valid: true });
        expect(preview.context?.addOns).toEqual([
          {
            id: "demo/add-on/reports",
            compatible: true,
            automaticChoices: [{ group: "reports.storage", value: "native" }],
            capabilities: selected.context?.capabilities,
          },
        ]);
      })
  );

  it.effect(
    "keeps automatically bundled internal capabilities out of the decision list",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        const id = "example/capability/cache";
        const report = yield* describeCatalog(
          {
            ...source,
            items: [
              ...source.items,
              {
                meta: {
                  nextHydra: {
                    compatibility: { requiresCapabilities: [id] },
                    id: "example/add-on/reports",
                    kind: "add-on",
                  },
                },
                name: "example-addon",
                registryDependencies: ["cache"],
                type: "registry:item",
              },
              {
                meta: {
                  nextHydra: {
                    compatibility: { provides: [id] },
                    id: "example/recipe/cache",
                    kind: "recipe",
                  },
                },
                name: "cache",
                type: "registry:item",
              },
            ],
          },
          {
            addOns: ["example:reports"],
            providers: { cms: "contentful" },
            recipes: {},
          },
          true
        );
        expect(report.context?.validation).toEqual({ valid: true });
        expect(
          report.catalog.capabilities?.map((capability) => capability.id)
        ).not.toContain(id);
        expect(report.context?.capabilities).toBeUndefined();
        expect(JSON.stringify(report)).not.toContain(id);
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "evaluates recipe availability with the same resolver that rejects a conflicting scaffold",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        const request: Selection = {
          addOns: [],
          providers: {
            auth: "clerk",
            cms: "contentstack",
            commerce: "shopify",
            search: "algolia",
          },
          recipes: { "commerce.purchasing": ["b2b"] },
        };
        const report = yield* describeCatalog(source, request, true);
        const checkout = report.context?.recipeGroups.find(
          (group) => group.id === "commerce.checkout"
        );
        expect(compatibility(checkout)).toStrictEqual({ hosted: true });
        const administration = report.context?.recipeGroups.find(
          (group) => group.id === "administration.host"
        );
        expect(compatibility(administration)).toMatchObject({
          admin: true,
          "merchant-center": false,
        });
        expect(
          report.catalog.recipeGroups.some(
            (group) =>
              group.id === "commerce.checkout" &&
              group.owners.includes("next-hydra/commerce/commercetools") &&
              !group.owners.includes("next-hydra/commerce/shopify") &&
              group.choices.some((choice) => choice.value === "custom")
          )
        ).toBeTruthy();
        expect(report.context?.validation).toMatchObject({
          error: {
            code: "RECIPE_CARDINALITY",
            details: { group: "administration.host" },
          },
          valid: false,
        });
        const invalid = yield* selectRegistryItems(source, {
          ...request,
          recipes: {
            ...request.recipes,
            "administration.host": ["merchant-center"],
            "commerce.checkout": ["hosted"],
          },
        }).pipe(Effect.flip);
        expect(cliDiagnostic(invalid).code).toBe("INCOMPATIBLE_SELECTION");
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "reports unknown providers and recipe mistakes with structured current choices",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        const provider = yield* selectRegistryItems(source, {
          addOns: [],
          providers: { cms: "missing" },
          recipes: {},
        }).pipe(Effect.flip);
        expect(cliDiagnostic(provider)).toMatchObject({
          code: "UNKNOWN_PROVIDER",
          details: { requested: "missing", slot: "cms" },
        });
        const choice = yield* recipeReferences(
          [
            {
              choices: [{ value: "one", title: "One", recipe: "recipe-one" }],
              id: "example",
              max: 1,
              min: 1,
              order: 0,
              title: "Example",
            },
          ],
          { addOns: [], providers: {}, recipes: { example: ["two"] } }
        ).pipe(Effect.flip);
        expect(cliDiagnostic(choice)).toMatchObject({
          code: "UNKNOWN_RECIPE_CHOICE",
          details: { available: ["one"], group: "example" },
        });
        const missing = yield* recipeReferences(
          [
            {
              choices: [{ value: "one", title: "One", recipe: "recipe-one" }],
              id: "example",
              max: 1,
              min: 1,
              order: 0,
              title: "Example",
            },
          ],
          { addOns: [], providers: {}, recipes: {} }
        ).pipe(Effect.flip);
        expect(cliDiagnostic(missing)).toMatchObject({
          code: "RECIPE_CARDINALITY",
          details: { max: 1, min: 1, requested: [] },
        });
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "persists ordered optional setup guidance and the actual selection without executing it",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const directory = yield* fs.makeTempDirectoryScoped();
        const selection: Selection = {
          addOns: ["an-extension"],
          providers: { cms: "new-provider" },
          recipes: { "future.group": ["custom"] },
        };
        yield* writeSetupReceipt(
          directory,
          {
            cliVersion: "1.2.3",
            selection,
            source: { commit: "source-revision", kind: "repository" },
          },
          "pending",
          [
            {
              item: "later",
              setup: {
                group: "later",
                optional: true,
                order: 20,
                steps: [
                  {
                    id: "later.configure",
                    title: "Configure later",
                    order: 1,
                    commands: ["example provision"],
                  },
                ],
                title: "Later",
              },
            },
            {
              item: "first",
              setup: {
                group: "first",
                order: 10,
                steps: [
                  { id: "first.configure", title: "Configure first", order: 1 },
                ],
                title: "First",
              },
            },
          ]
        );
        const receipt = yield* readSetupReceipt(directory);
        expect(receipt.selection).toEqual(selection);
        expect(receipt.dependencies).toBe("pending");
        expect(receipt.groups.map((group) => group.group)).toEqual([
          "first",
          "later",
        ]);
        expect(receipt.groups[1]?.steps[0]?.optional).toBeTruthy();
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
  );

  it("diagnoses parser failures and never exposes redacted source causes", () => {
    const parse = cliDiagnostic(
      new CliError.ShowHelp({
        commandPath: [],
        errors: [
          new CliError.UnrecognizedOption({
            option: "--recpie",
            suggestions: ["--recipe"],
          }),
        ],
      })
    );
    expect(parse).toMatchObject({
      code: "UNRECOGNIZED_OPTION",
      details: { option: "--recpie", suggestions: ["--recipe"] },
    });
    const privateCause = "marker-that-must-remain-private";
    const source = cliDiagnostic(
      new SourceAcquisitionFailed({
        diagnostic: Redacted.make(privateCause),
        phase: "clone",
      })
    );
    expect(source.details).toEqual({ phase: "clone" });
    expect(JSON.stringify(source)).not.toContain(privateCause);
  });

  it("reports partial-write and dependency failures with file-preserving recovery", () => {
    const partial = cliDiagnostic(
      new MaterializationFailed({
        completedFiles: ["package.json"],
        diagnostic: Redacted.make("private cause"),
        directory: "/example/project",
        failedFile: "apps/web/layout.tsx",
      })
    );
    expect(partial).toMatchObject({
      code: "MATERIALIZATION_FAILED",
      details: {
        completedFiles: ["package.json"],
        failedFile: "apps/web/layout.tsx",
      },
    });
    expect(
      partial.recovery.some((step) => /preserve/iu.test(step))
    ).toBeTruthy();
    const install = cliDiagnostic(
      new DependencyInstallationFailed({
        directory: "/example/project",
        phase: "exit",
      })
    );
    expect(install).toMatchObject({
      code: "DEPENDENCY_INSTALLATION_FAILED",
      details: { directory: "/example/project", phase: "exit" },
    });
    expect(
      install.recovery.some((step) => step.includes("existing project"))
    ).toBeTruthy();
    expect(JSON.stringify(partial)).not.toContain("private cause");
  });
});
