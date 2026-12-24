import { defineConfig } from "oxlint";

// These files are native Payload generator output. Validate their consumers
// with the installed compiler and native migrations instead of rewriting them.
export const payloadLintConfig = defineConfig({
  ignorePatterns: [
    "packages/cms-payload/payload-types.ts",
    "packages/cms-payload/base-import-map.ts",
    "packages/cms-payload/migrations/**",
    "packages/cms-payload-brands/migrations/**",
  ],
});
