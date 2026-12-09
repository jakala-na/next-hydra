/**
 * Files neither linted nor formatted: generated GraphQL declarations in any
 * app or package, and the rule plugins, which are not held to their own rules.
 */
export const applicationIgnorePatterns = [
  "packages/*/gql/*",
  "apps/*/gql/*",
  "tools/oxlint/anti-slop/**",
];
