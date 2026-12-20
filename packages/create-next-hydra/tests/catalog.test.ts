import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, FileSystem, Redacted } from "effect";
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
import { recipeReferences, selectRegistryItems } from "../src/selection.ts";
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

describe("Composition catalog", () => {
  it.effect(
    "selects the editorial Contentful provider and rejects unavailable search",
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
        const incompatible = yield* selectRegistryItems(source, {
          ...selection,
          providers: { ...selection.providers, search: "algolia" },
        }).pipe(Effect.flip);
        expect(cliDiagnostic(incompatible)).toMatchObject({
          code: "PROVIDER_FORBIDDEN",
          details: { slot: "search" },
        });
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.effect(
    "adds the Contentful product grid for both commerce providers",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        for (const commerce of ["commercetools", "shopify"]) {
          const result = yield* selectRegistryItems(source, {
            addOns: ["commerce-data"],
            providers: { auth: "clerk", cms: "contentful", commerce },
            recipes: {
              "commerce.checkout": [
                commerce === "shopify" ? "hosted" : "custom",
              ],
              "commerce.purchasing": ["b2c"],
            },
          });
          const selected = result.selectedItems.map((item) => item.name);
          expect(selected).toContain("cms-contentful-commerce");
          expect(selected).not.toContain("cms-contentful-editorial");
          expect(contentfulHomepages(result.selectedItems)).toEqual([
            "packages/cms-contentful/recipe/homepage.ts",
          ]);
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

  it.effect(
    "evaluates recipe availability with the same resolver that rejects a conflicting scaffold",
    () =>
      Effect.gen(function* () {
        const source = yield* registry();
        const request: Selection = {
          providers: {
            cms: "contentstack",
            commerce: "shopify",
            auth: "clerk",
            search: "algolia",
          },
          addOns: [],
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
          valid: false,
          error: {
            code: "RECIPE_CARDINALITY",
            details: { group: "commerce.checkout" },
          },
        });
        const invalid = yield* selectRegistryItems(source, {
          ...request,
          recipes: {
            ...request.recipes,
            "commerce.checkout": ["hosted"],
            "administration.host": ["merchant-center"],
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
          providers: { cms: "missing" },
          addOns: [],
          recipes: {},
        }).pipe(Effect.flip);
        expect(cliDiagnostic(provider)).toMatchObject({
          code: "UNKNOWN_PROVIDER",
          details: { slot: "cms", requested: "missing" },
        });
        const choice = yield* recipeReferences(
          [
            {
              id: "example",
              title: "Example",
              min: 1,
              max: 1,
              order: 0,
              choices: [{ value: "one", title: "One", recipe: "recipe-one" }],
            },
          ],
          { providers: {}, addOns: [], recipes: { example: ["two"] } }
        ).pipe(Effect.flip);
        expect(cliDiagnostic(choice)).toMatchObject({
          code: "UNKNOWN_RECIPE_CHOICE",
          details: { group: "example", available: ["one"] },
        });
        const missing = yield* recipeReferences(
          [
            {
              id: "example",
              title: "Example",
              min: 1,
              max: 1,
              order: 0,
              choices: [{ value: "one", title: "One", recipe: "recipe-one" }],
            },
          ],
          { providers: {}, addOns: [], recipes: {} }
        ).pipe(Effect.flip);
        expect(cliDiagnostic(missing)).toMatchObject({
          code: "RECIPE_CARDINALITY",
          details: { min: 1, max: 1, requested: [] },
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
          providers: { cms: "new-provider" },
          addOns: ["an-extension"],
          recipes: { "future.group": ["custom"] },
        };
        yield* writeSetupReceipt(
          directory,
          {
            selection,
            cliVersion: "1.2.3",
            source: { kind: "repository", commit: "source-revision" },
          },
          "pending",
          [
            {
              item: "later",
              setup: {
                group: "later",
                title: "Later",
                order: 20,
                optional: true,
                steps: [
                  {
                    id: "later.configure",
                    title: "Configure later",
                    order: 1,
                    commands: ["example provision"],
                  },
                ],
              },
            },
            {
              item: "first",
              setup: {
                group: "first",
                title: "First",
                order: 10,
                steps: [
                  { id: "first.configure", title: "Configure first", order: 1 },
                ],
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
        phase: "clone",
        diagnostic: Redacted.make(privateCause),
      })
    );
    expect(source.details).toEqual({ phase: "clone" });
    expect(JSON.stringify(source)).not.toContain(privateCause);
  });

  it("reports partial-write and dependency failures with file-preserving recovery", () => {
    const partial = cliDiagnostic(
      new MaterializationFailed({
        completedFiles: ["package.json"],
        failedFile: "apps/web/layout.tsx",
        directory: "/example/project",
        diagnostic: Redacted.make("private cause"),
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
