import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import next from "ultracite/oxlint/next";
import react from "ultracite/oxlint/react";
import vitestBase from "ultracite/oxlint/vitest";

// Match the application formatter policy inside Ultracite's test override.
const vitest = defineConfig({
  ...vitestBase,
  overrides: vitestBase.overrides?.map((override) => ({
    ...override,
    rules: {
      ...override.rules,
      "vitest/padding-around-expect-groups": "off",
    },
  })),
});

export default defineConfig({
  extends: [core, next, react, vitest],
  ignorePatterns: [
    "**/gql/**",
    "**/*.d.ts",
    "**/.next/**",
    "**/node_modules/**",
  ],
  rules: {
    "func-style": "off",
    "react/function-component-definition": "off",
    // React Compiler cannot optimize a throw inside the OAuth callback's try block.
    "react/todo": "off",
    "sort-keys": "warn",
    "typescript/consistent-type-definitions": "off",
    "typescript/prefer-nullish-coalescing": [
      "error",
      { ignorePrimitives: { string: true } },
    ],
    "typescript/strict-boolean-expressions": [
      "error",
      { allowNullableBoolean: true, allowNullableString: true },
    ],
    // Keep event handlers and test helpers local to their callers.
    "unicorn/consistent-function-scoping": "off",
  },
});
