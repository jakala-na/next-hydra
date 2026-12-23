import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Array as EffectArray, Effect, FileSystem, Redacted } from "effect";
import { CliError } from "effect/cli";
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
import type { RegistryCatalog } from "../src/shadcn.ts";
import { shopCatalog } from "./fixtures/shop-catalog.ts";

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

const reportsCatalog: RegistryCatalog = {
  name: "demo",
  homepage: "",
  items: [
    { name: "app-web", type: "registry:item" },
    storageOwner("reports", ["native", "local"]),
    ...["native", "local"].map((name) => ({
      name,
      title: `${name} records`,
      type: "registry:item" as const,
      meta: {
        nextHydra: {
          id: `demo/recipe/${name}`,
          kind: "recipe",
          compatibility: { provides: ["storage"] },
        },
      },
    })),
  ],
};

describe("Composition catalog", () => {
  it.effect(
    "renders usable flags and resolves graph edges to canonical IDs",
    () =>
      Effect.gen(function* () {
        const report = yield* describeCatalog(
          shopCatalog(),
          undefined,
          true,
          undefined,
          true
        );
        expect(renderCatalog(report, true)).toContain("--without <slot>");
        expect(renderCatalog(report, false)).toContain(
          "--recipe buying=companies"
        );
        expect(report.catalog.edges).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              kind: "recipe-choice",
              from: "example/shop",
              to: "example/hosted",
              value: "hosted",
            }),
            expect.objectContaining({
              kind: "requires",
              from: "example/hosted",
              to: "example/consumers",
            }),
          ])
        );
        const { catalog } = yield* describeCatalog(
          reportsCatalog,
          undefined,
          true,
          undefined,
          true
        );
        expect(catalog.nodes).toContainEqual(
          expect.objectContaining({ id: "storage", kind: "capability" })
        );
        const nodes = new Set(catalog.nodes?.map((node) => node.id));
        expect(
          catalog.edges?.filter(
            ({ from, to }) => !nodes.has(from) || !nodes.has(to)
          )
        ).toEqual([]);
      })
  );

  it.effect(
    "defers automatic selection until the earlier question rules out a choice",
    () =>
      Effect.gen(function* () {
        const source = shopCatalog();
        const request = { providers: { commerce: "shop" }, addOns: [] };
        const preview = (buyer?: string) =>
          describeCatalog(
            source,
            {
              ...request,
              recipes: buyer ? { buying: [buyer] } : {},
            },
            true
          );
        const partial = yield* preview();
        expect(partial.context?.selection.recipes).toEqual({});
        const consumers = yield* preview("consumers");
        expect(
          compatibility(
            consumers.context?.recipeGroups.find(
              (group) => group.id === "checkout"
            )
          )
        ).toEqual({ custom: true, hosted: true });
        const companies = yield* preview("companies");
        expect(companies.context?.automaticChoices).toEqual([
          { group: "checkout", value: "custom" },
        ]);
        const invalid = yield* selectRegistryItems(source, {
          ...request,
          recipes: { buying: ["companies"], checkout: ["hosted"] },
        }).pipe(Effect.flip);
        expect(cliDiagnostic(invalid).code).toBe("INCOMPATIBLE_SELECTION");
      })
  );

  it.effect(
    "distinguishes a pending supplier from a chosen one and reports its activation path",
    () =>
      Effect.gen(function* () {
        const request = { providers: {}, addOns: ["reports"] };
        const pending = yield* describeCatalog(reportsCatalog, request, true);
        expect(pending.catalog.nodes).toBeUndefined();
        expect(pending.context?.validation).toMatchObject({
          valid: false,
          error: {
            code: "RECIPE_CARDINALITY",
            details: { group: "reports.storage" },
          },
        });
        expect(pending.context?.capabilities).toEqual([
          { id: "storage", status: "missing", providedBy: [] },
        ]);
        const complete = yield* describeCatalog(
          reportsCatalog,
          {
            ...request,
            recipes: { "reports.storage": ["local"] },
          },
          true
        );
        expect(complete.context).toMatchObject({
          validation: { valid: true },
          capabilities: [
            {
              id: "storage",
              status: "filled",
              providedBy: ["demo/recipe/local"],
            },
          ],
        });
        expect(renderCatalog(complete, true)).toContain(
          "--recipe reports.storage=local → demo/recipe/local (local records)"
        );
      })
  );

  it.effect(
    "reports conflicts between a selected recipe and a supplier from another namespace",
    () =>
      Effect.gen(function* () {
        const report = yield* describeCatalog(
          {
            ...reportsCatalog,
            items: [
              ...reportsCatalog.items,
              {
                name: "extra-storage",
                type: "registry:item",
                meta: {
                  nextHydra: {
                    id: "partner/add-on/storage",
                    kind: "add-on",
                    compatibility: { provides: ["storage"] },
                  },
                },
              },
            ],
          },
          {
            providers: {},
            addOns: ["reports", "partner:storage"],
            recipes: { "reports.storage": ["native"] },
          },
          true
        );
        expect(
          report.catalog.capabilities?.find((entry) => entry.id === "storage")
            ?.options
        ).toContainEqual({
          recipe: "partner/add-on/storage",
          title: "partner/add-on/storage",
          when: ["--add-on partner:storage"],
        });
        expect(report.context?.capabilities).toContainEqual(
          expect.objectContaining({ id: "storage", status: "conflict" })
        );
        expect(report.context?.validation.valid).toBeFalsy();
      })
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
        const id = "example/capability/cache";
        const report = yield* describeCatalog(
          {
            name: "demo",
            homepage: "",
            items: [
              { name: "app-web", type: "registry:item" },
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
            providers: {},
            recipes: {},
          },
          true
        );
        expect(report.context?.validation).toEqual({ valid: true });
        expect(report.catalog.capabilities).toBeUndefined();
        expect(report.context?.capabilities).toBeUndefined();
        expect(JSON.stringify(report)).not.toContain(id);
      })
  );

  it.effect(
    "reports unknown providers and recipe mistakes with structured current choices",
    () =>
      Effect.gen(function* () {
        const source = shopCatalog();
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
      })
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
