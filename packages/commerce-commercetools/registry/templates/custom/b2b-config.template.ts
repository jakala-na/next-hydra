/*{% echo imports %}*/
import type { NextConfig } from "next";

export function withCommerceRuntime(config: NextConfig): NextConfig {
  return {
    ...config,
    turbopack: {
      ...config.turbopack,
      resolveAlias: {
        ...config.turbopack?.resolveAlias,
        "@repo/commerce-core/bindings": "./lib/commerce-runtime.ts",
        "@repo/commerce-checkout/bindings": "./lib/commerce-runtime.ts",

        "@repo/commerce-b2b/bindings": "./lib/commerce-runtime.ts",
        "@repo/commerce-b2b/invitation-bindings": "./lib/commerce-runtime.ts",
        "@repo/company-registration/member-invitation-runtime":
          "./lib/app-runtime.ts",
      },
    },
  };
}
