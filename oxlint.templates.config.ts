import { defineConfig } from "oxlint";

import {
  applicationLintConfig,
  composeLintConfig,
} from "./tools/oxlint/application.ts";
import { commerceImportBoundaryConfig } from "./tools/oxlint/commerce-boundaries.ts";

// Templates are TypeScript with Liquid directives in comments, so lint reads
// every branch at once. Their types exist only after rendering, where
// `workspace:check` verifies each composed application.
export default defineConfig({
  ...composeLintConfig(applicationLintConfig, [
    commerceImportBoundaryConfig,
    {
      ignorePatterns: [
        "**/*",
        "!**/",
        "!**/*.template.ts",
        "!**/*.template.tsx",
      ],
      rules: {
        // Directives are inline comments.
        "no-inline-comments": "off",
        // Rendering hoists imports and separates them from the code below.
        "import/first": "off",
        "import/newline-after-import": "off",
      },
    },
  ]),
  options: { typeAware: false },
});
