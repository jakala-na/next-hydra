import { expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { readStringArray } from "../src/literal-definitions.ts";
import { renderTemplate } from "../src/templates.ts";

it.effect(
  "reads literal arrays, local constant aliases and spreads without executing the module",
  () =>
    Effect.gen(function* () {
      const values = yield* readStringArray(
        "feature/permissions.ts",
        "permissions",
        `
      import "a-provider-sdk-that-must-never-be-loaded";
      const sideEffect = (() => { throw new Error("must not run"); })();
      const invite = "company.members.invite";
      const members = [invite, "company.members.remove"] as const;
      export const permissions = [...members, "company.profile.update"] as const satisfies readonly string[];
    `
      );
      expect(values).toEqual([
        "company.members.invite",
        "company.members.remove",
        "company.profile.update",
      ]);
    })
);

for (const [name, source] of [
  ["function calls", "export const permissions = getPermissions();"],
  [
    "imported values",
    'import { values } from "./other"; export const permissions = values;',
  ],
  ["mutable definitions", 'export let permissions = ["members.invite"];'],
  ["unexported definitions", 'const permissions = ["members.invite"];'],
  [
    "circular constants",
    "const a = b; const b = a; export const permissions = a;",
  ],
  [
    "duplicate constants",
    'export const permissions = ["a"]; export const permissions = ["b"];',
  ],
  ["non-array exports", 'export const permissions = "members.invite";'],
  ["empty permission names", 'export const permissions = [""];'],
  ["non-string values", "export const permissions = [1];"],
  ["invalid syntax", 'export const permissions = ["members.invite";'],
] as const) {
  it.effect(`rejects ${name} as a typed composition failure`, () =>
    Effect.gen(function* () {
      expect(
        yield* readStringArray(
          "feature/permissions.ts",
          "permissions",
          source
        ).pipe(Effect.flip)
      ).toMatchObject({ _tag: "InvalidComposition" });
    })
  );
}

it.effect(
  "renders deduplicated literal values without adding domain imports",
  () =>
    Effect.gen(function* () {
      const rendered = yield* renderTemplate(
        {
          slots: { permissions: "string-array" },
          source: "manifest.template.ts",
          target: "core/manifest.ts",
        },
        [
          {
            export: "permissions",
            module: "feature/b.ts",
            owner: "b",
            slot: "permissions",
            target: "core/manifest.ts",
          },
          {
            export: "permissions",
            module: "feature/a.ts",
            owner: "a",
            slot: "permissions",
            target: "core/manifest.ts",
          },
        ],
        "/*{% echo imports %}*/\nexport const permissions = {/*{{ slots.permissions }}*/};",
        (source) =>
          Effect.succeed(
            source === "feature/a.ts"
              ? 'export const permissions = ["a.read", "shared.read"] as const;'
              : 'export const permissions = ["b.read", "shared.read"] as const;'
          )
      );
      expect(rendered).toBe(
        'export const permissions = ["a.read", "shared.read", "b.read"] as const;\n'
      );
    })
);

it.effect(
  "rejects literal sources outside the workspace before reading them",
  () =>
    Effect.gen(function* () {
      let reads = 0;
      const failure = yield* renderTemplate(
        {
          slots: { permissions: "string-array" },
          source: "manifest.template.ts",
          target: "core/manifest.ts",
        },
        [
          {
            export: "permissions",
            module: "../outside.ts",
            owner: "feature",
            slot: "permissions",
            target: "core/manifest.ts",
          },
        ],
        "/*{% echo imports %}*/\nexport const permissions = {/*{{ slots.permissions }}*/};",
        () =>
          Effect.sync(() => {
            reads += 1;
            return "";
          })
      ).pipe(Effect.flip);
      expect(failure).toMatchObject({ _tag: "InvalidComposition" });
      expect(reads).toBe(0);
    })
);

const messageTemplate = {
  slots: { messages: "json-object" },
  source: "i18n/en.json",
  target: "i18n/en.json",
} as const;

const purchaseMessages = {
  export: "default",
  module: "purchase/registry/messages/en.json",
  owner: "purchase",
  slot: "messages",
  target: messageTemplate.target,
};

it.effect("renders contributed message keys alongside shared keys", () =>
  Effect.gen(function* () {
    const result = yield* renderTemplate(
      messageTemplate,
      [purchaseMessages],
      '{"web":{"header":{"home":"Home"}}}',
      () => Effect.succeed('{"web":{"purchase":{"submit":"Place order"}}}')
    );
    expect(JSON.parse(result)).toEqual({
      web: { header: { home: "Home" }, purchase: { submit: "Place order" } },
    });
  })
);

it.effect("rejects a contribution that would replace an existing message", () =>
  Effect.gen(function* () {
    const failure = yield* renderTemplate(
      messageTemplate,
      [purchaseMessages],
      '{"web":{"purchase":{"submit":"Place order"}}}',
      () => Effect.succeed('{"web":{"purchase":{"submit":"Overwrite"}}}')
    ).pipe(Effect.flip);
    expect(failure.message).toContain(
      "Duplicate JSON key web.purchase.submit in purchase/registry/messages/en.json"
    );
  })
);
