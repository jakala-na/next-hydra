import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Redacted } from "effect";
import { CliError } from "effect/cli";
import { loadRegistry } from "shadcn/registry";

import { describeChoices, renderChoices } from "../src/choices-command.ts";
import { cliDiagnostic } from "../src/cli-diagnostics.ts";
import {
  DependencyInstallationFailed,
  MaterializationFailed,
  SourceAcquisitionFailed,
} from "../src/errors.ts";
import { Selection } from "../src/model.ts";
import {
  recipeReferences,
  registryIndex,
  selectRegistryItems,
} from "../src/selection.ts";
import { readSetupReceipt, writeSetupReceipt } from "../src/setup-receipt.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const registry = () =>
  Effect.promise(() =>
    loadRegistry({ cwd: root, registryFile: "registry.json" })
  );

it.effect(
  "discovers all authored choices and dependency declarations without a selected stack",
  () =>
    Effect.gen(function* () {
      const report = yield* describeChoices(yield* registry(), undefined, true);
      expect(report.catalog.providers.map((provider) => provider.name)).toEqual(
        expect.arrayContaining([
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
      ).toBe(true);
      expect(
        report.catalog.edges?.some((edge) => edge.kind === "requires")
      ).toBe(true);
      expect(renderChoices(report, true)).toContain("--without <slot>");
      expect(renderChoices(report, false)).toContain(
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
      const report = yield* describeChoices(source, request, true);
      const checkout = report.context?.recipeGroups.find(
        (group) => group.id === "commerce.checkout"
      );
      expect(
        checkout?.choices.find((choice) => choice.value === "hosted")
          ?.compatible
      ).toBe(true);
      expect(
        checkout?.choices.some((choice) => choice.value === "custom")
      ).toBe(false);
      const administration = report.context?.recipeGroups.find(
        (group) => group.id === "administration.host"
      );
      expect(
        administration?.choices.find(
          (choice) => choice.value === "merchant-center"
        )?.compatible
      ).toBe(false);
      expect(
        administration?.choices.find((choice) => choice.value === "admin")
          ?.compatible
      ).toBe(true);
      expect(
        report.catalog.recipeGroups.some(
          (group) =>
            group.id === "commerce.checkout" &&
            group.owners.includes("next-hydra/commerce/commercetools") &&
            !group.owners.includes("next-hydra/commerce/shopify") &&
            group.choices.some((choice) => choice.value === "custom")
        )
      ).toBe(true);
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
      expect(receipt.groups[1]?.steps[0]?.optional).toBe(true);
      expect(
        JSON.parse(yield* fs.readFileString(`${directory}/next-hydra.json`))
      ).toEqual(selection);
      expect(yield* fs.readDirectory(directory)).toEqual(
        expect.arrayContaining(["next-hydra.json", "setup-steps.json"])
      );
      yield* fs.writeFileString(
        `${directory}/next-hydra.json`,
        JSON.stringify({
          ...selection,
          providers: { cms: "different-provider" },
        })
      );
      const stale = yield* readSetupReceipt(directory).pipe(Effect.flip);
      expect(cliDiagnostic(stale)).toMatchObject({ code: "SETUP_GUIDE_STALE" });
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
  expect(partial.recovery.some((step) => /preserve/i.test(step))).toBe(true);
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
  ).toBe(true);
  expect(JSON.stringify(partial)).not.toContain("private cause");
});
