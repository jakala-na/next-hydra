import { defineConfig } from "oxfmt";

import { applicationFormatConfig } from "./tools/oxlint/formatting.ts";

export default defineConfig({
  ...applicationFormatConfig,
  // Import order in source templates determines which Liquid branch owns each import.
  overrides: [
    ...(applicationFormatConfig.overrides ?? []),
    { files: ["**/*.template.{ts,tsx}"], options: { sortImports: false } },
  ],
  ignorePatterns: [
    ...(applicationFormatConfig.ignorePatterns ?? []),
    ".scratch/**",
    "repos/**",
  ],
});
