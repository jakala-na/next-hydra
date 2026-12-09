import { defineConfig } from "oxlint";

import {
  applicationLintConfig,
  composeLintConfig,
} from "./tools/oxlint/application.ts";
import { commerceImportBoundaryConfig } from "./tools/oxlint/commerce-boundaries.ts";
import { storybookLintConfig } from "./tools/oxlint/storybook.ts";

// Applications receive tools/oxlint/application.ts and the configurations
// their packages contribute (see tools/oxlint/registry.json). This checkout
// lints every package, so it applies all of them, plus its own rules.
const maintainerLintConfig = defineConfig({
  ignorePatterns: [
    "repos/**",
    // Checked as native syntax + Liquid by composition, then typechecked
    // after rendering against each materialized application's dependency graph.
    "**/*.template.ts",
    "**/*.template.tsx",
  ],
  overrides: [
    {
      files: ["oxlint.boundaries.config.ts"],
      rules: {
        "sort-keys": "off",
      },
    },
  ],
});

export default composeLintConfig(applicationLintConfig, [
  commerceImportBoundaryConfig,
  storybookLintConfig,
  maintainerLintConfig,
]);
