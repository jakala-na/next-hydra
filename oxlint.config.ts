import { defineConfig } from "oxlint";

import {
  applicationLintConfig,
  composeLintConfig,
} from "./tools/oxlint/application.ts";
import { commerceImportBoundaryConfig } from "./tools/oxlint/commerce-boundaries.ts";
import { payloadLintConfig } from "./tools/oxlint/payload.ts";
import { storybookLintConfig } from "./tools/oxlint/storybook.ts";

// Applications receive tools/oxlint/application.ts and the configurations
// their packages contribute (see tools/oxlint/registry.json). This checkout
// lints every package, so it applies all of them, plus its own rules.
const maintainerLintConfig = defineConfig({
  ignorePatterns: [
    "repos/**",
    // Composed copies of the source this checkout lints.
    "workspaces/**",
    // oxlint.templates.config.ts lints these without type information.
    "**/*.template.ts",
    "**/*.template.tsx",
  ],
  overrides: [
    {
      // These files import modules that only composition or the Canvas build
      // creates, such as `@/env` and the component registries, or run only
      // inside a composed application. Their types are unknown here, so the
      // rules below would report every use. Linting a composed application
      // checks the same files with real types.
      files: [
        "apps/cli/src/index.ts",
        "apps/ct-admin/registry/templates/**",
        "apps/web/app/\\[locale\\]/\\[\\[...url\\]\\]/page.tsx",
        "apps/web/app/api/revalidate/route.ts",
        "apps/web/components/layout/account-menu-client.tsx",
        "apps/web/i18n/request.ts",
        "apps/web/lib/registration-rest-client.ts",
        "packages/auth-clerk/registry/apps/**",
        "packages/cms-contentstack/cli/provisioning/runtime-credentials-live.ts",
        "packages/cms-contentstack/components/component-renderer.tsx",
        "packages/cms-contentstack/components/pages/landing-page.tsx",
        "packages/cms-contentstack/lib/landing-page.ts",
        "packages/cms-contentstack/lib/page-metadata.ts",
        "packages/cms-contentstack/registry/shopify/**",
        "packages/cms-drupal/components/canvas-component-tree.tsx",
        "packages/cms-drupal/components/component-renderer.tsx",
        "packages/cms-drupal/components/page-renderer.tsx",
        "packages/cms-drupal/components/page.tsx",
        "packages/cms-drupal/components/pages/landing-page.tsx",
        "packages/cms-drupal/registry/apps/web/app/api/canvas/component-preview/layout.tsx",
        "packages/cms-payload/registry/apps/**",
      ],
      rules: {
        "typescript/no-redundant-type-constituents": "off",
        "typescript/no-unsafe-argument": "off",
        "typescript/no-unsafe-assignment": "off",
        "typescript/no-unsafe-call": "off",
        "typescript/no-unsafe-member-access": "off",
        "typescript/no-unsafe-return": "off",
        "typescript/strict-boolean-expressions": "off",
      },
    },
    {
      // The CLI program is generated during composition. Without it, the
      // source checkout sees an unknown service requirement at runMain.
      files: ["apps/cli/src/index.ts"],
      rules: { "effecttsgo/missing-effect-context": "off" },
    },
  ],
});

export default composeLintConfig(applicationLintConfig, [
  commerceImportBoundaryConfig,
  storybookLintConfig,
  payloadLintConfig,
  maintainerLintConfig,
]);
