import type { LintExtension } from "./application.ts";

export const storybookLintConfig: LintExtension = {
  overrides: [
    {
      // Story files pair 1:1 with a vendor shadcn component and follow its
      // conditional rendering style.
      files: ["apps/storybook/stories/*.stories.tsx"],
      rules: {
        "typescript/strict-boolean-expressions": "off",
      },
    },
  ],
};
