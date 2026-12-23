import {
  applicationLintConfig,
  composeLintConfig,
} from "./tools/oxlint/application.ts";
/*{% echo imports %}*/

export default composeLintConfig(
  { ...applicationLintConfig, options: { maxWarnings: 0 } },
  [/*{% echo slots.extensions %}*/]
);
