import type { OxlintConfig } from "oxlint";

const commerceProviderPatterns = [
  "@repo/commerce-shopify",
  "@repo/commerce-shopify/**",
  "@repo/commerce-commercetools",
  "@repo/commerce-commercetools/**",
];

const restrictedCommerceImports = (
  group: string[],
  message: string
): NonNullable<OxlintConfig["rules"]>["no-restricted-imports"] => [
  "error",
  {
    patterns: [
      {
        regex: String.raw`^\.\.?/(?:.*/)?(?:bindings|invitation-bindings)(?:\.[cm]?[jt]sx?)?$`,
        importNames: ["NextCommerce", "Actions", "CommerceActions"],
        allowTypeImports: true,
        message:
          "Import application-selected runtimes through their public @repo/.../bindings alias. Relative value imports bypass the application's provider selection.",
      },
      { group, message },
    ],
  },
];

export const commerceImportBoundaryConfig = {
  rules: {
    "no-restricted-imports": restrictedCommerceImports(
      commerceProviderPatterns,
      "Import the installed commerce provider only from an application composition or tooling root."
    ),
  },
  overrides: [
    {
      files: ["apps/ct-admin/**"],
      rules: {
        "no-restricted-imports": restrictedCommerceImports(
          [
            ...commerceProviderPatterns,
            "!@repo/commerce-commercetools/merchant-center/**",
            "!@repo/commerce-commercetools/graphql",
          ],
          "The Merchant Center host composes only its provider-owned entry modules."
        ),
      },
    },
    {
      files: [
        "packages/commerce-shopify/{checkout,customer-account,company}/**/*.{ts,tsx}",
      ],
      rules: {
        "no-restricted-imports": restrictedCommerceImports(
          [
            ...commerceProviderPatterns,
            "!@repo/commerce-shopify/checkout/bindings",
            "!@repo/commerce-shopify/customer-account/bindings",
          ],
          "Provider checkout adapters may import their application-selected runtime binding."
        ),
      },
    },
    {
      files: ["packages/commerce-commercetools/checkout/**/*.{ts,tsx}"],
      rules: {
        "no-restricted-imports": restrictedCommerceImports(
          [
            ...commerceProviderPatterns,
            "!@repo/commerce-commercetools/checkout/bindings",
          ],
          "Provider checkout adapters may import their application-selected runtime binding."
        ),
      },
    },
    {
      files: ["apps/web/env.ts", "apps/cli/env.ts"],
      rules: {
        "no-restricted-imports": restrictedCommerceImports(
          [...commerceProviderPatterns, "!@repo/commerce-commercetools/keys"],
          "This environment root may import only the provider's keys module."
        ),
      },
    },
    {
      files: ["apps/api/env.ts"],
      rules: {
        "no-restricted-imports": restrictedCommerceImports(
          [...commerceProviderPatterns, "!@repo/commerce-commercetools/keys"],
          "The API environment root may import only the provider's keys module."
        ),
      },
    },
    {
      files: ["apps/api/lib/checkout/runtime.ts"],
      rules: {
        "no-restricted-imports": restrictedCommerceImports(
          [
            ...commerceProviderPatterns,
            "!@repo/commerce-commercetools/address-book",
            "!@repo/commerce-commercetools/cart",
            "!@repo/commerce-commercetools/commerce-accounts",
          ],
          "The Checkout runtime may import only the provider Layers it composes."
        ),
      },
    },
    {
      files: ["apps/api/lib/registration/runtime.ts"],
      rules: {
        "no-restricted-imports": restrictedCommerceImports(
          [
            ...commerceProviderPatterns,
            "!@repo/commerce-commercetools/commerce-accounts",
            "!@repo/commerce-commercetools/registration",
            "!@repo/commerce-commercetools/versioned-store",
          ],
          "The Registration runtime may import only the provider Layers it composes."
        ),
      },
    },
    {
      files: ["apps/cli/src/program.ts"],
      rules: {
        "no-restricted-imports": restrictedCommerceImports(
          [...commerceProviderPatterns, "!@repo/commerce-commercetools/cli"],
          "The CLI program may import only the provider's CLI module."
        ),
      },
    },
    {
      files: ["apps/web/lib/commerce-layers.ts"],
      rules: {
        "no-restricted-imports": restrictedCommerceImports(
          [
            ...commerceProviderPatterns,
            "!@repo/commerce-commercetools/provider",
          ],
          "The Web composition root may import only the provider's named Layer bundle."
        ),
      },
    },
    {
      files: [
        "packages/commerce-core/**",
        "packages/commerce-b2b/**",
        "packages/commerce-b2c/**",
        "packages/commerce-checkout/**",
      ],
      rules: {
        "no-restricted-imports": restrictedCommerceImports(
          [
            "@commercetools/platform-sdk",
            "@commercetools/platform-sdk/**",
            "@commercetools/ts-client",
            "@commercetools/ts-client/**",
            "@gql.tada/cli-utils",
            "@gql.tada/cli-utils/**",
            ...commerceProviderPatterns,
            "@repo/versioned-store",
            "@repo/versioned-store/**",
            "@t3-oss/env-core",
            "@t3-oss/env-nextjs",
            "@t3-oss/env-core/**",
            "@t3-oss/env-nextjs/**",
            "@urql/core",
            "@urql/core/**",
            "chalk",
            "chalk/**",
            "commander",
            "commander/**",
            "dotenv",
            "dotenv/**",
            "gql.tada",
            "gql.tada/**",
            "ora",
            "ora/**",
            "urql",
            "urql/**",
            "wonka",
            "wonka/**",
          ],
          "Core commerce may import only provider-neutral dependencies."
        ),
      },
    },
  ],
};
