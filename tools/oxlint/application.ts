import { fileURLToPath } from "node:url";

import {
  effectNative,
  recommended as effectRecommended,
} from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "oxlint";
import type { OxlintConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import next from "ultracite/oxlint/next";
import react from "ultracite/oxlint/react";
import vitestBase from "ultracite/oxlint/vitest";

import { applicationIgnorePatterns } from "./ignore-patterns.ts";

// Ultracite's vitest override wins over later extends/local overrides for the same
// files, so patch that override in place for @effect/vitest testers.
const vitest = defineConfig({
  ...vitestBase,
  overrides: vitestBase.overrides?.map((override) => ({
    ...override,
    rules: {
      ...override.rules,
      // Let the formatter own test spacing. Both test() and it() are used
      // by Vitest and the Effect test helpers.
      "vitest/consistent-test-it": "off",
      "vitest/padding-around-after-all-blocks": "off",
      "vitest/padding-around-after-each-blocks": "off",
      "vitest/padding-around-before-all-blocks": "off",
      "vitest/padding-around-before-each-blocks": "off",
      "vitest/padding-around-describe-blocks": "off",
      "vitest/padding-around-expect-groups": "off",
      "vitest/padding-around-test-blocks": "off",
      "vitest/no-standalone-expect": [
        "error",
        {
          additionalTestBlockFunctions: [
            "effect",
            "it.effect",
            "it.effect.each",
            "it.live",
            "live",
            "test.effect",
            "test.live",
          ],
        },
      ],
      // Syntactic rule with no type information: it cannot tell a `Context.Service`
      // class from a `Schema.Struct` value, and rewrites `describe("X", ...)` to
      // `describe(X, ...)` for both. Vitest requires a function there.
      "vitest/prefer-describe-function-title": "off",
      // `toStrictEqual` also compares prototypes, so rewriting `toEqual` breaks
      // every assertion that checks a Schema/Data class instance against a plain
      // object literal. Failures surface only at run time, not in typecheck.
      "vitest/prefer-strict-equal": "off",
    },
  })),
});

const plugin = (specifier: string) =>
  fileURLToPath(new URL(specifier, import.meta.url));

// The native API preset includes both global bans and checks that recognize
// Effect code. Keep the latter everywhere, including mixed Next.js modules.
// The blanket preferences belong in domain and service modules. For example,
// Next.js must see literal process.env.NEXT_PUBLIC_* reads in browser code.
const nativePreferences = Object.fromEntries(
  Object.entries(effectNative.rules ?? {}).filter(
    ([rule]) =>
      !rule.endsWith("-in-effect") &&
      // Async callbacks in tests and framework entry points must return Promises.
      rule !== "effecttsgo/async-function" &&
      rule !== "effecttsgo/instance-of-schema" &&
      rule !== "effecttsgo/unsafe-effect-type-assertion"
  )
);
const effect = defineConfig({
  ...effectRecommended,
  rules: Object.fromEntries(
    Object.entries(effectRecommended.rules ?? {}).filter(
      ([rule]) => !Object.hasOwn(nativePreferences, rule)
    )
  ),
});

/**
 * The lint rules every application starts with. oxlint.config.ts extends them
 * with rules contributed by the selected packages.
 */
export const applicationLintConfig = defineConfig({
  extends: [core, react, next, vitest, effect],
  ignorePatterns: [
    ...(core.ignorePatterns ?? []),
    ...applicationIgnorePatterns,
    // shadcn components follow their own style, and adding them again overwrites
    // any fixes. Remove this line to lint them like the rest of the application.
    "packages/design-system/components/ui/**",
    ".agent/**",
    ".agents/**",
    ".claude/**",
    ".codex/**",
    ".continue/**",
    ".cursor/**",
    ".gemini/**",
    ".opencode/**",
    ".pi/**",
    ".roo/**",
    ".windsurf/**",
  ],
  // Resolved from this module, so a configuration that extends it can live
  // in any directory.
  jsPlugins: [
    { name: "anti-slop", specifier: plugin("./anti-slop/index.ts") },
    {
      name: "anti-slop-effect",
      specifier: plugin("./anti-slop/effect/index.ts"),
    },
  ],
  rules: {
    "anti-slop-effect/no-service-constructor-imports": "error",
    "anti-slop/no-chained-type-assertions": "error",
    "anti-slop/no-known-value-widening": "error",
    "anti-slop/no-module-mocking": "error",
    "anti-slop/no-object-parameters": "error",
    "anti-slop/no-reflect-apply": "error",
    "anti-slop/no-reflect-get": "error",
    "anti-slop/no-runtime-typeof": "error",
    "anti-slop/no-shape-in-symbol-names": "error",
    "anti-slop/no-unknown-returns": "error",
    "anti-slop/no-unknown-type-aliases": "error",
    "anti-slop/no-unsafe-dictionary-type": "error",
    "anti-slop/no-widen-then-assert": "error",
    "anti-slop/require-safety-comment-for-type-assertion": "error",
    // Default max is 20, which components and workflow functions with many
    // mutually exclusive branches exceed for legitimate reasons, not tangled
    // logic. Raised so lint-driven edits aren't forced to extract throwaway
    // helpers just to dodge the number; still catches genuinely unreadable
    // functions.
    complexity: ["error", { max: 40 }],
    "effecttsgo/async-function": "off",
    // An explicit absence (Effect<undefined>) is narrower than Effect<void>.
    "effecttsgo/effect-succeed-with-void": "off",
    // Service methods can construct a fresh operation and span on every call.
    // Changing them to values is a service API decision.
    "effecttsgo/lazy-effect": "off",
    "func-names": "off",
    "func-style": "off",
    "import/no-namespace": "warn",
    "jsx-a11y/label-has-associated-control": "warn",
    "jsx-a11y/no-noninteractive-element-interactions": "warn",
    "jsx-a11y/no-static-element-interactions": "warn",
    "jsx-a11y/prefer-tag-over-role": "warn",
    "no-console": "warn",
    "no-empty": "warn",
    "no-magic-numbers": "off",
    "no-shadow": "warn",
    "no-useless-escape": "off",
    "oxc/no-barrel-file": "off",
    // Effect modules intentionally co-locate related Schema classes, including
    // tagged errors, and Schema.TaggedError is a class factory rather than a
    // thrown value. These structural rules misclassify those domain modules.
    "max-classes-per-file": "off",
    "unicorn/throw-new-error": "off",
    // Effect combinators transform Effect values through callback-based APIs;
    // they are not Promise chains that can be rewritten to async/await.
    "promise/prefer-await-to-callbacks": "off",
    "promise/prefer-await-to-then": "off",
    radix: "warn",
    "react/function-component-definition": "off",
    // React Compiler reports unsupported syntax (notably yield* in Effect
    // generators) as TODOs. Keep its actionable diagnostics enabled.
    "react/todo": "off",
    "react/no-array-index-key": "warn",
    "react/no-danger": "warn",
    "react/no-unstable-nested-components": "warn",
    "sort-keys": "off",
    // Effect generators use `return yield* failure` as a typed terminal exit,
    // which this syntax-only rule reports as an inconsistent return value.
    "typescript/consistent-return": "off",
    "typescript/consistent-type-definitions": "off",
    // Off by default, re-enabled for the Next apps below. A workspace package is
    // type-checked against its own tsconfig, where `Route` from `next` is the
    // unnarrowed default, so `href as Route` looks redundant and the autofix
    // removes it. The apps compile those same sources with their generated
    // `.next/types` route declarations in scope, where the assertion is required.
    "typescript/no-unnecessary-type-assertion": "off",
    "typescript/prefer-optional-chain": "warn",
    // `name || "Unknown"` replaces an empty string too, which is what an empty
    // CMS field, form value or environment variable needs. `??` would show the
    // blank. Other types still need `??`.
    "typescript/prefer-nullish-coalescing": [
      "error",
      { ignorePrimitives: { string: true } },
    ],
    // Keep the cases where implicit coercion hides a real bug, drop the ones
    // where it doesn't:
    //   - nullable number stays flagged (default): `if (count)` silently skips 0.
    //   - always-truthy object stays flagged: catches dead branches, and an
    //     array needs an explicit `.length > 0` rather than an existence check.
    //   - `any` and inconsistent-truthiness unions stay flagged: genuinely
    //     ambiguous.
    //   - nullable string/boolean are allowed: `if (name)` treating "" or
    //     undefined as absent is the intended reading essentially everywhere,
    //     and spelling it out needs a type guard per call site to
    //     keep narrowing, which is pure noise for no behaviour change.
    "typescript/strict-boolean-expressions": [
      "error",
      { allowNullableBoolean: true, allowNullableString: true },
    ],
    // Autofix strips arguments that are required but undefined-able, silently
    // changing behaviour: `Effect.succeed(undefined)`, `Option.some(undefined)`,
    // `reduce(fn, undefined)`, `mockResolvedValue(undefined)`.
    "unicorn/no-useless-undefined": "off",
    // Helpers local to an Effect program belong beside the steps that use them.
    "unicorn/consistent-function-scoping": "off",
    "unicorn/prefer-node-protocol": "warn",
    "use-isnan": "warn",
  },
  overrides: [
    {
      // TypeScript checks redeclarations and allows a schema and its type
      // to share a name.
      files: ["**/*.{ts,tsx,mts,cts}"],
      rules: { "no-redeclare": "off" },
    },
    {
      // Tests use structural fixtures for data-only schema classes. Production
      // code must construct the class, including nested inputs.
      files: ["**/*.test.{ts,tsx}", "packages/*/testing/**"],
      rules: {
        "typescript/no-unsafe-class-instance-assignment": "off",
        "effecttsgo/schema-class-object-literal": "off",
      },
    },
    {
      // Empty projections intentionally have no keys until the first pick.
      files: [
        "packages/actions/index{,.test}.ts",
        "packages/commerce-commercetools/custom-fields/reader.ts",
        "packages/commerce-commercetools/product-attributes/reader.ts",
      ],
      rules: { "typescript/no-generated-empty-object-type": "off" },
    },
    {
      // A loading region contains layout, headings and skeletons. An output
      // element can only contain phrasing content.
      files: [
        "packages/commerce-b2b/customer-account/loading.tsx",
        "packages/commerce-core/orders/loading.tsx",
        "packages/design-system/components/commerce/blocks/product-collection.tsx",
        "packages/design-system/components/commerce/blocks/product-detail-skeleton.tsx",
        "packages/design-system/components/layout/customer-area.tsx",
      ],
      rules: { "jsx-a11y/prefer-tag-over-role": "off" },
    },
    {
      files: ["packages/*/domain/**/*.ts", "packages/*/services/**/*.ts"],
      rules: nativePreferences,
    },
    {
      // Environment definitions validate named inputs for Next.js cache tracking.
      files: [
        "**/keys.ts",
        "**/env.ts",
        "**/*-keys.ts",
        "**/*-env.ts",
        "**/environment.ts",
      ],
      rules: { "effecttsgo/process-env": "off" },
    },
    {
      files: ["packages/testing/**"],
      rules: {
        "unicorn/prefer-module": "off",
      },
    },
    {
      // These roots own the generated route types, so the rule sees the same
      // types `next build` does and its fixes are trustworthy here.
      files: ["apps/web/**", "apps/api/**"],
      rules: {
        "typescript/no-unnecessary-type-assertion": "error",
      },
    },
  ],
});

/** What a package can add to the application rules. */
export type LintExtension = Pick<
  OxlintConfig,
  "ignorePatterns" | "overrides" | "rules"
>;
const extensionKeys = new Set(["ignorePatterns", "overrides", "rules"]);

/**
 * Adds extensions to a base: their ignore patterns and overrides apply after
 * the base's, and each of their rules replaces the base's setting for it.
 */
export const composeLintConfig = (
  base: OxlintConfig,
  extensions: readonly LintExtension[]
) => {
  const unsupported = extensions.flatMap((extension) =>
    Object.keys(extension).filter((key) => !extensionKeys.has(key))
  );
  if (unsupported.length > 0) {
    // Fail instead of dropping settings a package expects to apply.
    throw new Error(
      `Lint extensions can add only ignorePatterns, overrides and rules, not ${unsupported.join(", ")}.`
    );
  }
  const rules: NonNullable<OxlintConfig["rules"]> = { ...base.rules };
  for (const extension of extensions) {
    Object.assign(rules, extension.rules);
  }
  return defineConfig({
    ...base,
    ignorePatterns: [
      ...(base.ignorePatterns ?? []),
      ...extensions.flatMap((extension) => extension.ignorePatterns ?? []),
    ],
    overrides: [
      ...(base.overrides ?? []),
      ...extensions.flatMap((extension) => extension.overrides ?? []),
    ],
    rules,
  });
};
