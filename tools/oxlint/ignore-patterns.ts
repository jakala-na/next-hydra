/**
 * Files neither linted nor formatted: generated GraphQL declarations in any
 * app or package, the configuration Drupal exports in its own style, the
 * untyped Canvas prop type generator, and the rule plugins, which are not held
 * to their own rules.
 */
export const applicationIgnorePatterns = [
  "packages/*/gql/*",
  "apps/*/gql/*",
  "packages/*/registry/*/gql/*",
  "apps/drupal/recipes/*/config/**",
  "packages/cms-drupal/scripts/generate-canvas-component-types.mjs",
  "tools/oxlint/anti-slop/**",
];
