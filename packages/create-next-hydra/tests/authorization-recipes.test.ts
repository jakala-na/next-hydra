import { fileURLToPath } from "node:url";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema } from "effect";
import { loadRegistry } from "shadcn/registry";
import ts from "typescript";

import { selectRegistryItems } from "../src/selection.ts";
import { readTemplateDefinitions, renderTemplate } from "../src/templates.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const storefrontTarget = "packages/auth-contract/permissions/storefront.ts";
const adminTarget = "packages/auth-contract/permissions/admin.ts";

/** Check the actual rendered imports and inference, not just template text. */
const checkManifestTypes = (rendered: ReadonlyMap<string, string>) => {
  const options: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    paths: { "@repo/*": [`${root}packages/*`] },
    skipLibCheck: true,
    strict: true,
    target: ts.ScriptTarget.ES2022,
    types: [],
  };
  const sources = new Map(
    [...rendered].map(([target, source]) => [`${root}${target}`, source])
  );
  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (
    file,
    languageVersion,
    onError,
    shouldCreateNewSourceFile
  ) => {
    const source = sources.get(file);
    return source === undefined
      ? getSourceFile(file, languageVersion, onError, shouldCreateNewSourceFile)
      : ts.createSourceFile(
          file,
          source,
          options.target ?? ts.ScriptTarget.ES2022,
          true
        );
  };
  const program = ts.createProgram([...sources.keys()], options, host);
  expect(
    ts
      .getPreEmitDiagnostics(program)
      .map((diagnostic) =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")
      )
  ).toEqual([]);
  const checker = program.getTypeChecker();
  const permissions = new Map<string, string[]>();
  for (const target of rendered.keys()) {
    const source = program.getSourceFile(`${root}${target}`);
    const moduleSymbol = source && checker.getSymbolAtLocation(source);
    const authorization =
      moduleSymbol &&
      checker
        .getExportsOfModule(moduleSymbol)
        .find((symbol) => symbol.name === "authorization");
    if (!source || !authorization) {
      throw new Error(`Missing authorization export: ${target}`);
    }
    const type = checker.getTypeOfSymbolAtLocation(authorization, source);
    const has = type.getProperty("has");
    const signature =
      has &&
      checker.getTypeOfSymbolAtLocation(has, source).getCallSignatures()[0];
    const parameter = signature?.parameters[0];
    if (!parameter) {
      throw new Error(`Missing permission parameter: ${target}`);
    }
    const accepted = checker.getTypeOfSymbolAtLocation(parameter, source);
    if (accepted.flags === ts.TypeFlags.Never) {
      permissions.set(target, []);
      continue;
    }
    const names = (accepted.isUnion() ? accepted.types : [accepted]).map(
      (member) => {
        if (!member.isStringLiteral()) {
          throw new Error(
            `Permission names widened to ${checker.typeToString(member)} in ${target}`
          );
        }
        return member.value;
      }
    );
    permissions.set(target, names);
  }
  return permissions;
};

const compositions = [
  {
    addOns: [],
    admin: false,
    commerce: undefined,
    company: false,
    customer: false,
    name: "CMS without commerce",
  },
  {
    addOns: [],
    admin: false,
    commerce: "shopify",
    company: false,
    customer: true,
    name: "Shopify B2C",
  },
  {
    addOns: ["commerce-shopify-b2b"],
    admin: false,
    commerce: "shopify",
    company: true,
    customer: false,
    name: "Shopify B2B",
  },
  {
    addOns: ["commerce-shopify-company-registration"],
    admin: true,
    commerce: "shopify",
    company: true,
    customer: false,
    name: "Shopify company registration and Admin",
  },
  {
    addOns: ["commerce-commercetools-checkout"],
    admin: false,
    commerce: "commercetools",
    company: false,
    customer: true,
    name: "commercetools hosted B2C",
  },
  {
    addOns: [],
    admin: true,
    commerce: "commercetools",
    company: true,
    customer: true,
    name: "commercetools combined storefront and Admin",
  },
];

for (const auth of ["clerk", "workos"]) {
  for (const composition of compositions) {
    it.effect(
      `composes typed ${auth} ${composition.name} permissions with isolated Admin`,
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const registry = yield* Effect.promise(
            async () =>
              await loadRegistry({ cwd: root, registryFile: "registry.json" })
          );
          const baseProviders = { auth, cms: "contentstack" };
          const providers =
            composition.commerce === undefined
              ? baseProviders
              : { ...baseProviders, commerce: composition.commerce };
          const selected = yield* selectRegistryItems(registry, {
            addOns: composition.addOns,
            providers,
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
          const manifest = definitions.get("auth-contract");
          expect(manifest?.templates).toHaveLength(2);
          const rendered = new Map<string, string>();
          for (const template of manifest?.templates ?? []) {
            const source = yield* fs.readFileString(
              `${root}${template.source}`
            );
            rendered.set(
              template.target,
              yield* renderTemplate(
                template,
                bindings.filter(
                  (binding) => binding.target === template.target
                ),
                source,
                (file) => fs.readFileString(`${root}${file}`)
              )
            );
          }
          const names = checkManifestTypes(rendered);
          const storefront = names.get(storefrontTarget) ?? [];
          const admin = names.get(adminTarget) ?? [];
          const dependencies = new Set(
            selected.requirements
              .filter(
                (entry) =>
                  entry.target === "packages/auth-contract/package.json"
              )
              .map((entry) => entry.name)
          );
          expect({
            admin: new Set(admin),
            company: storefront.includes("company.members.invite"),
            customer: storefront.includes("customer.profile.update"),
            domainDependencies: [...dependencies].filter((name) =>
              [
                "@repo/commerce-b2b",
                "@repo/commerce-b2c",
                "@repo/company-registration",
              ].includes(name)
            ),
            domainImports: [...rendered.values()].some((source) =>
              /from ["']@repo\/(?:commerce|company-registration)/u.test(source)
            ),
            packaged: [...rendered.keys()].every((target) =>
              target.startsWith("packages/")
            ),
            storefrontReview: storefront.some((name) =>
              name.startsWith("registration.")
            ),
          }).toEqual({
            admin: new Set(
              composition.admin
                ? ["registration.read", "registration.decide"]
                : []
            ),
            company: composition.company,
            customer: composition.customer,
            domainDependencies: [],
            domainImports: false,
            packaged: true,
            storefrontReview: false,
          });
          expect(
            selected.selectedItems.some(
              (item) =>
                item.name === "authorization" ||
                /^auth-(?:clerk|workos)-(?:b2b|b2c|registration)-permissions$/u.test(
                  item.name
                )
            )
          ).toBeFalsy();
        }).pipe(Effect.provide(NodeServices.layer))
    );
  }
}

it.effect(
  "keeps the core package independent of domain and auth provider packages",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const manifest = yield* Schema.decodeEffect(
        Schema.fromJsonString(
          Schema.Struct({
            dependencies: Schema.Record(Schema.String, Schema.String),
          })
        )
      )(yield* fs.readFileString(`${root}packages/auth-contract/package.json`));
      expect(
        Object.keys(manifest.dependencies).filter((name) =>
          /^@repo\/(?:commerce-|company-registration|auth-clerk|auth-workos)/u.test(
            name
          )
        )
      ).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer))
);
