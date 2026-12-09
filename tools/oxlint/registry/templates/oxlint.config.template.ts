import {
  applicationLintConfig,
  composeLintConfig,
} from "./tools/oxlint/application.ts";
/*{% echo imports %}*/

export default composeLintConfig(applicationLintConfig, [
  /*{% echo slots.extensions %}*/
]);
