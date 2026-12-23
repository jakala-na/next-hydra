import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import {
  isCompositionTemplate,
  eligiblePackageFile,
} from "../src/file-policy.ts";
import { parseTemplate } from "../src/template-language.ts";
import { renderTemplate } from "../src/templates.ts";
import type { Template } from "../src/templates.ts";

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
    "renders optional regions independently and omits their inactive imports",
    () =>
      Effect.gen(function* () {
        const template: Template = {
          ...example,
          slots: { lead: "element", trail: "element" },
        };
        const authored = `/*{% echo imports %}*/
export const content = (
  <main>
    {/*{% if enabled.lead %}*/}
    <header>{/*{{ slots.lead }}*/}</header>
    {/*{% endif %}*/}
    {/*{% if enabled.trail %}*/}
    <footer>{/*{{ slots.trail }}*/}</footer>
    {/*{% endif %}*/}
  </main>
);`;
        for (const slots of [[], ["lead"], ["trail"], ["lead", "trail"]]) {
          const bindings = slots.map((slot) => ({
            export: slot === "lead" ? "Intro" : "Outro",
            module: `./${slot}`,
            owner: "test",
            slot,
            target: template.target,
          }));
          const output = yield* renderTemplate(template, bindings, authored);
          expect(output.includes("<header>")).toBe(slots.includes("lead"));
          expect(output.includes("<footer>")).toBe(slots.includes("trail"));
          expect(output.includes('from "./lead"')).toBe(slots.includes("lead"));
          expect(output.includes('from "./trail"')).toBe(
            slots.includes("trail")
          );
          expect(output).not.toMatch(/\/\*\{%|\{\/\*\{\{/u);
        }
      })
  );
});
