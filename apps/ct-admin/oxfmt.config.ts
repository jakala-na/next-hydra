import { defineConfig } from "oxfmt";

import { applicationFormatConfig } from "../../tools/oxlint/formatting.ts";

export default defineConfig({
  ...applicationFormatConfig,
  ignorePatterns: [
    ...(applicationFormatConfig.ignorePatterns ?? []),
    "**/gql/**",
    "**/.next/**",
    "**/node_modules/**",
  ],
});
