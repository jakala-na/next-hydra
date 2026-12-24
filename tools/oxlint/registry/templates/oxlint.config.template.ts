import {
  applicationLintConfig,
  composeLintConfig,
} from "./tools/oxlint/application.ts";
/*{% echo imports %}*/

export default composeLintConfig(
  { ...applicationLintConfig, options: { maxWarnings: 0 } },
  [
    // The source repository audits these migration suggestions. A generated
    // project's zero-warning check focuses on actionable errors. Remove this
    // extension to include the full set of Effect upgrade suggestions.
    {
      rules: {
        // The installed stack uses Effect's CLI, HTTP and process APIs.
        "effecttsgo/unstable-api-usage": "off",
        // Branding changes structural compatibility at public schema boundaries.
        "effecttsgo/schema-class-missing-brand": "off",
        // Keep the current combinator style when upgrading Effect.
        "effecttsgo/all-of-map-to-for-each": "off",
        "effecttsgo/catch-conditional-refail-to-catch-if": "off",
        "effecttsgo/effect-succeed-with-undefined": "off",
        "effecttsgo/flat-map-conditional-to-filter-or-fail": "off",
        "effecttsgo/flat-map-provide-service-to-provide-service-effect": "off",
        "effecttsgo/map-some-to-as-some": "off",
        "effecttsgo/on-exit-failure-to-on-error": "off",
        "effecttsgo/option-match-boolean-to-predicate": "off",
        "effecttsgo/option-match-to-from-option": "off",
        "effecttsgo/prefer-succeed-some-or-none": "off",
        "effecttsgo/provide-layer-succeed-to-provide-service": "off",
        "effecttsgo/run-of-exit-to-run-exit": "off",
        "effecttsgo/timeout-catch-tag-to-timeout-or-else": "off",
      },
      overrides: [
        {
          // Native collections and synchronous decoders are also used outside
          // Effect programs. Keep the separate in-Effect checks active.
          files: ["packages/*/domain/**/*.ts", "packages/*/services/**/*.ts"],
          rules: {
            "effecttsgo/global-json": "off",
            "effecttsgo/prefer-effect-array": "off",
            "effecttsgo/prefer-effect-number": "off",
            "effecttsgo/prefer-effect-record": "off",
            "effecttsgo/prefer-effect-string": "off",
            "effecttsgo/schema-sync": "off",
          },
        },
      ],
    },
    /*{% echo slots.extensions %}*/
  ]
);
