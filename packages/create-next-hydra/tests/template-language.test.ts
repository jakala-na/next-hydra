import { describe, expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { format } from "oxfmt";
import { loadRegistry } from "shadcn/registry";
import ts from "typescript";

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
    "renders every production template before and after formatting, with empty and selected bindings",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = path.resolve(import.meta.dirname, "../../..");
        const registry = yield* Effect.promise(
          async () =>
            await loadRegistry({ cwd: root, registryFile: "registry.json" })
        );
        const declarations = yield* readTemplateDefinitions(
          registry.items,
          new Set()
        );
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
          const formatted = yield* Effect.promise(
            async () => await format(template.source, authored)
          );
          expect(formatted.errors).toHaveLength(0);
          const bindings: Binding[] = Object.keys(template.slots).map(
            (slot, index) => ({
              export: `Binding${index}`,
              module: "features/bindings.ts",
              owner: "test",
              slot,
              target: template.target,
            })
          );
          // The custom runtime requires a purchasing context and payment implementation.
          const selections = template.source.endsWith(
            "/custom/app-runtime.template.ts"
          )
            ? [
                bindings.filter((binding) => binding.slot !== "company"),
                bindings,
              ]
            : [[], bindings];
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
            expect({ output: after, source: template.source }).toEqual({
              output: before,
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
    "renders all 128 optional layout combinations without leaking inactive properties or directives",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const template: Template = {
          slots: {
            account: "element",
            businessUnit: "element",
            cart: "element",
            commerce: "wrapper",
            mobileSearch: "element",
            regionSelector: "element",
            search: "element",
          },
          source: "apps/web/registry/templates/layout.template.tsx",
          target: "apps/web/app/[locale]/layout.tsx",
        };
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
          const parsed = ts.createSourceFile(
            template.target,
            output,
            ts.ScriptTarget.Latest,
            true,
            ts.ScriptKind.TSX
          );
          const identifiers = new Set<string>();
          const visit = (node: ts.Node) => {
            if (ts.isIdentifier(node)) {
              identifiers.add(node.text);
            }
            ts.forEachChild(node, visit);
          };
          visit(parsed);
          for (const [slot, property] of Object.entries({
            account: "AccountSlot",
            businessUnit: "BusinessUnitSwitcher",
            cart: "CartSlot",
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
