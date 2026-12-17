import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import next from "ultracite/oxlint/next";
import react from "ultracite/oxlint/react";
import vitest from "ultracite/oxlint/vitest";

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
  },
});
