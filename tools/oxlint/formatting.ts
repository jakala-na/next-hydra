import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

/** The formatting every application starts with. */
export const applicationFormatConfig = defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    // Generated GraphQL declarations and email previews in any app or package.
    "packages/*/gql/*",
    "apps/*/gql/*",
    "apps/email/.react-email/",
    "tools/oxlint/anti-slop/**",
  ],
  sortPackageJson: false,
});
