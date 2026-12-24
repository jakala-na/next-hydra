import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

import { applicationIgnorePatterns } from "./ignore-patterns.ts";

/** The formatting every application starts with. */
export const applicationFormatConfig = defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    ...applicationIgnorePatterns,
  ],
  sortPackageJson: false,
  // Preserve the authored order of utility classes across generated templates.
  sortTailwindcss: false,
});
