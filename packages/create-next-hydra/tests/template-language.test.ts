import { parseEnv } from "node:util";

import { describe, expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { format } from "oxfmt";
import { loadRegistry } from "shadcn/registry";
import {
  ScriptKind,
  isIdentifier,
  isJsxText,
  isLiteralExpression,
} from "typescript/ast";
import type { Node } from "typescript/ast";
import { API } from "typescript/sync";

import {
  isCompositionTemplate,
  eligiblePackageFile,
} from "../src/file-policy.ts";
import { readStringArray } from "../src/literal-definitions.ts";
import { runtime } from "../src/runtime.ts";
import { parseTemplate } from "../src/template-language.ts";
import { renderTemplate, readTemplateDefinitions } from "../src/templates.ts";
import type { Binding, Template } from "../src/templates.ts";

const example: Template = {
  slots: { account: "element" },
  source: "example.template.tsx",
  target: "example.tsx",
};
const source = `/*{% echo imports %}*/
export const content = <main>{ /*{% if enabled.account %}*/
  {/*{{ slots.account }}*/}
  /*{% endif %}*/ }</main>;`;

function sourceStructure(file: string, code: string) {
  using api = new API();
  using parsed = api.createSourceFile(file, code);
  const structure: (string | number)[] = [];
  const visit = (node: Node) => {
    structure.push(node.kind);
    if (isIdentifier(node) || isLiteralExpression(node)) {
      structure.push(node.text);
    } else if (isJsxText(node)) {
      structure.push(node.text.replaceAll(/\s*\n\s*/gu, " ").trim());
    }
    node.forEachChild(visit);
    structure.push("end");
  };
  visit(parsed.sourceFile);
  return structure;
}

describe("Comment-based composition templates", () => {
  it("reports conditional typos in branches that would not render", () => {
    expect(() =>
      parseTemplate(
        example,
        source.replace("enabled.account", "enabled.acount")
      )
    ).toThrow(
      /example\.template\.tsx:\d+:\d+: unknown template variable: enabled\.acount/u
    );
  });

  it("rejects missing or repeated slot output even when it appears in a condition", () => {
    expect(() =>
      parseTemplate(example, source.replace("{/*{{ slots.account }}*/}", ""))
    ).toThrow("must emit exactly one slots.account");
    expect(() =>
      parseTemplate(example, `${source}\n/*{% echo slots.account %}*/`)
    ).toThrow("must emit exactly one slots.account");
    expect(() =>
      parseTemplate(
        example,
        source
          .replace("enabled.account", "slots.account")
          .replace("{/*{{ slots.account }}*/}", "")
      )
    ).toThrow("must emit exactly one slots.account");
  });

  it("rejects dynamic paths and tags outside the statically checked contract", () => {
    expect(() =>
      parseTemplate(
        example,
        source.replace("enabled.account", "enabled[imports]")
      )
    ).toThrow("dynamic template paths");
    expect(() =>
      parseTemplate(example, `/*{% assign local = imports %}*/\n${source}`)
    ).toThrow("unsupported template tag: assign");
  });

  it.each(["output", "echo"])(
    "does not count a filter argument as a required slot %s",
    (directive) => {
      const filtered = "slots.account | default: slots.cart";
      const output =
        directive === "output"
          ? `{/*{{ ${filtered} }}*/}`
          : `/*{% echo ${filtered} %}*/`;
      expect(() =>
        parseTemplate(
          { ...example, slots: { account: "element", cart: "element" } },
          directive === "output"
            ? `/*{% echo imports %}*/ export const content = <main>${output}</main>;`
            : `/*{% echo imports %}*/ ${output} export const content = <main />;`
        )
      ).toThrow("must emit exactly one slots.cart");
      expect(() =>
        parseTemplate(
          { ...example, slots: { account: "element", cart: "element" } },
          `/*{% echo imports %}*/
export const content = <main>{/*{{ slots.account | default: slots.cart }}*/}{/*{{ slots.cart }}*/}</main>;`
        )
      ).not.toThrow();
      expect(() =>
        parseTemplate(
          example,
          source.replace(
            "slots.account",
            "slots.account | default: slots.acount"
          )
        )
      ).toThrow("unknown template variable: slots.acount");
    }
  );

  it("distinguishes quoted property names from nested paths in skipped branches", () => {
    const wrapper: Template = { ...example, slots: { commerce: "wrapper" } };
    const authored = `/*{% echo imports %}*/
/*{% if enabled.commerce %}*/
export const content = <main>
  {/*{{ slots["commerce.open"] }}*/}
  {/*{{ slots.commerce.close }}*/}
</main>;
/*{% endif %}*/`;
    expect(() => parseTemplate(wrapper, authored)).toThrow(
      "unknown template variable"
    );
    expect(() =>
      parseTemplate(
        wrapper,
        authored.replace('slots["commerce.open"]', 'slots["commerce"]["open"]')
      )
    ).not.toThrow();
  });

  it("preserves declared slot names containing dots", () => {
    const dotted: Template = {
      ...example,
      slots: { "account.extra": "element" },
    };
    const authored = source
      .replace("enabled.account", 'enabled["account.extra"]')
      .replace("slots.account", 'slots["account.extra"]');
    expect(() => parseTemplate(dotted, authored)).not.toThrow();
    expect(() =>
      parseTemplate(
        dotted,
        authored.replace('slots["account.extra"]', "slots.account.extra")
      )
    ).toThrow("unknown template variable");
  });

  it.effect(
    "renders imports above code and leaves no trace of conditions around JSX",
    () =>
      Effect.gen(function* () {
        const output = yield* renderTemplate(
          example,
          [
            {
              export: "Account",
              module: "./account",
              owner: "test",
              slot: "account",
              target: example.target,
            },
          ],
          `/*{% echo imports %}*/
export const first = 1;
/*{% if enabled.account %}*/
import { second } from "./second";
export const sum = first + second;
/*{% endif %}*/
export const content = (
  <main>
    {/*{% if enabled.account %}*/}
    {/*{{ slots.account }}*/}
    {/*{% endif %}*/}
  </main>
);`
        );
        expect(output).toBe(`import { Account } from "./account";
import { second } from "./second";

export const first = 1;

export const sum = first + second;

export const content = (
  <main>
    <Account />
  </main>
);
`);
      })
  );

  it("reports native syntax errors before rendering", () => {
    expect(() =>
      parseTemplate(example, `${source}\nexport const broken = ;`)
    ).toThrow("Expression expected");
  });

  it("keeps native-extension template authoring files out of copied package source", () => {
    for (const file of [
      "components/example.template.tsx",
      "example.template.ts",
      "example.ts.template",
    ]) {
      expect(isCompositionTemplate(file)).toBeTruthy();
      expect(eligiblePackageFile(file)).toBeFalsy();
    }
    expect(eligiblePackageFile("example.ts")).toBeTruthy();
  });

  it.effect(
    "verifies every production template using its declared input type",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = path.resolve(import.meta.dirname, "../../..");
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const declarations = yield* readTemplateDefinitions(registry.items);
        const definitions = [
          ...new Map(
            [...declarations.values()].flatMap((definition) =>
              (definition.templates ?? []).map(
                (template) => [template.source, template] as const
              )
            )
          ).values(),
        ];
        expect(definitions.length).toBeGreaterThan(21);
        for (const template of definitions) {
          const authored = yield* fs.readFileString(
            path.join(root, template.source)
          );
          if (template.slots.messages === "json-object") {
            const fixture = {
              templateVerification: { label: "Selected copy" },
            };
            const base = yield* renderTemplate(template, [], authored);
            const merged = yield* renderTemplate(
              template,
              [
                {
                  export: "default",
                  module: "fixture.json",
                  owner: "test",
                  slot: "messages",
                  target: template.target,
                },
              ],
              authored,
              () => Effect.succeed(JSON.stringify(fixture))
            );
            expect(JSON.parse(merged)).toEqual({
              ...JSON.parse(base),
              ...fixture,
            });
            continue;
          }
          if (Object.values(template.slots).includes("string-lines")) {
            const base = yield* renderTemplate(template, [], authored);
            const variables = { COMPOSITION_EXAMPLE: "selected" };
            const merged = yield* renderTemplate(
              template,
              Object.keys(template.slots).map((slot) => ({
                export: "values",
                module: "fixture.ts",
                owner: "test",
                slot,
                target: template.target,
              })),
              authored,
              () =>
                Effect.succeed(
                  'export const values = ["COMPOSITION_EXAMPLE=selected"] as const;'
                )
            );
            expect(parseEnv(merged)).toEqual({
              ...parseEnv(base),
              ...variables,
            });
            continue;
          }
          const formatted = yield* Effect.promise(
            async () => await format(template.source, authored)
          );
          expect({ source: template.source, errors: formatted.errors }).toEqual(
            {
              source: template.source,
              errors: [],
            }
          );
          const bindings: Binding[] = Object.keys(template.slots).map(
            (slot, index) => ({
              export: `Binding${index}`,
              module: "features/bindings.ts",
              owner: "test",
              slot,
              target: template.target,
            })
          );
          // Some production templates require a binding to form valid code.
          // Optional layout bindings are exercised independently below.
          const selections = [bindings];
          if (template.source.endsWith("/custom/app-runtime.template.ts")) {
            selections.unshift(
              bindings.filter((binding) => binding.slot !== "company")
            );
          }
          if (
            template.source.endsWith("/cli/runtime-applications.template.ts")
          ) {
            selections.unshift([]);
          }
          for (const selected of selections) {
            const before = yield* renderTemplate(
              template,
              selected,
              authored,
              (file) =>
                Effect.succeed(
                  `export const ${selected.find((binding) => binding.module === file)?.export ?? "values"} = ["example.permission"] as const;`
                )
            );
            const after = yield* renderTemplate(
              template,
              selected,
              formatted.code,
              (file) =>
                Effect.succeed(
                  `export const ${selected.find((binding) => binding.module === file)?.export ?? "values"} = ["example.permission"] as const;`
                )
            );
            expect({
              output: sourceStructure(template.target, after),
              source: template.source,
            }).toEqual({
              output: sourceStructure(template.target, before),
              source: template.source,
            });
            if (
              template.source.endsWith("/cli/runtime-applications.template.ts")
            ) {
              expect(
                yield* readStringArray(
                  template.target,
                  "commerceRuntimeApplications",
                  after
                )
              ).toEqual(
                selected.length === 0 ? ["web"] : ["web", "example.permission"]
              );
            }
          }
        }
      }).pipe(Effect.provide(runtime))
  );

  it.effect(
    "renders every optional layout combination without leaking inactive properties or directives",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = path.resolve(import.meta.dirname, "../../..");
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const declarations = yield* readTemplateDefinitions(registry.items);
        const template = [...declarations.values()]
          .flatMap((definition) => definition.templates ?? [])
          .find(({ target }) => target === "apps/web/app/[locale]/layout.tsx");
        if (!template) {
          throw new Error("The storefront layout template is missing.");
        }
        const authored = yield* fs.readFileString(
          path.resolve(import.meta.dirname, "../../../", template.source)
        );
        const slots = Object.keys(template.slots);
        for (let mask = 0; mask < 2 ** slots.length; mask += 1) {
          const selected: Binding[] = slots
            .filter((_, index) => Math.floor(mask / 2 ** index) % 2 === 1)
            .map((slot) => ({
              export: `Selected_${slot}`,
              module: `./${slot}`,
              owner: "test",
              slot,
              target: template.target,
            }));
          const output = yield* renderTemplate(
            template,
            selected,
            authored,
            (file) =>
              Effect.succeed(
                `export const ${selected.find((binding) => binding.module === file)?.export ?? "values"} = ["example.permission"] as const;`
              )
          );
          using api = new API();
          using parsed = api.createSourceFile(template.target, output, {
            scriptKind: ScriptKind.TSX,
          });
          const identifiers = new Set<string>();
          const visit = (node: Node) => {
            if (isIdentifier(node)) {
              identifiers.add(node.text);
            }
            node.forEachChild(visit);
          };
          visit(parsed.sourceFile);
          for (const [slot, property] of Object.entries({
            account: "AccountSlot",
            businessUnit: "BusinessUnitSwitcher",
            cart: "CartSlot",
            impersonation: "Selected_impersonation",
            commerce: "Selected_commerce",
            mobileSearch: "Selected_mobileSearch",
            search: "headerSearch",
          })) {
            expect({ mask, present: identifiers.has(property), slot }).toEqual({
              mask,
              present: selected.some((binding) => binding.slot === slot),
              slot,
            });
          }
          expect(output).not.toMatch(/\/\*\{%|\{\/\*\{\{/u);
        }
      }).pipe(Effect.provide(runtime))
  );
});
