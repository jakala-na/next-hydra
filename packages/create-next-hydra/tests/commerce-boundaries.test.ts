// @vitest-environment node

import nodePath from "node:path";

import { describe, expect, it } from "vitest";

import {
  checkApplicationRuntimeBindingSource,
  checkCommerceBoundaries,
  checkCommerceB2BDependencies,
  checkCommerceCoreDependencies,
  checkCommerceDomainImports,
  checkDesignSystemCommerceDependencies,
  checkProviderCoreImports,
  checkGeneratedProductAttributesSource,
  extractImportSpecifiers,
  repositoryFiles,
} from "../src/commerce-boundaries.ts";

const repoRoot = nodePath.resolve(import.meta.dirname, "../../..");

describe("Commerce provider boundaries", () => {
  it("permits catalog invalidation only in the provider's framework receiver", () => {
    const imports = ["@repo/commerce-core/product/invalidation"];
    expect(checkProviderCoreImports(imports, "product/events.ts")).toEqual([]);
    expect(
      checkProviderCoreImports(imports, "product/mapping.ts")
    ).toHaveLength(1);
    expect(
      checkCommerceDomainImports(
        ["next/cache"],
        "product/public-catalog-runtime.ts"
      )
    ).toHaveLength(1);
  });

  it("keeps domain imports independent of framework and presentation code", () => {
    expect(
      checkCommerceDomainImports(
        ["effect", "@repo/i18n/config", "../domain/cart"],
        "services/carts.ts"
      )
    ).toStrictEqual([]);
    expect(
      checkCommerceDomainImports(
        [
          "next/headers",
          "../cart/cart-context",
          "@repo/commerce-core/bindings",
        ],
        "services/carts.ts"
      )
    ).toHaveLength(3);
  });

  it("keeps the design system independent of commerce schemas and protocols", () => {
    expect(
      checkDesignSystemCommerceDependencies(["react", "@repo/i18n"])
    ).toStrictEqual([]);
    expect(
      checkDesignSystemCommerceDependencies([
        "@repo/commerce-core",
        "@repo/commerce-core/cart/public-state",
      ])
    ).toHaveLength(2);
  });

  it("keeps providers on domain entry points within core", () => {
    expect(
      checkProviderCoreImports([
        "@repo/commerce-core/product",
        "@repo/commerce-core/product/selection",
        "@repo/commerce-core/catalog",
        "@repo/commerce-core/catalog/product-model",
        "@repo/commerce-core/domain/cart",
        "@repo/commerce-core/services/carts",
        "@repo/commerce-core/fulfillment/model",
        "@repo/commerce-core/fulfillment/service",
        "@repo/commerce-core/fulfillment/validation",
      ])
    ).toStrictEqual([]);
    expect(
      checkProviderCoreImports([
        "@repo/commerce-core/cart",
        "@repo/commerce-core/bindings",
      ])
    ).toHaveLength(2);
  });

  it("keeps catalog file loading in provider tooling rather than runtime or domain modules", () => {
    const imports = ["@repo/commerce-core/catalog/files"];
    expect(checkProviderCoreImports(imports, "catalog/migrations.ts")).toEqual(
      []
    );
    expect(
      checkProviderCoreImports(imports, "product/mapping.ts")
    ).toHaveLength(1);
    expect(
      checkCommerceDomainImports(imports, "catalog/model.ts")
    ).toHaveLength(1);
  });

  it("keeps model generation in CLI tooling and model definitions in the domain", () => {
    const generator = ["@repo/commerce-core/catalog/generate"];
    expect(
      checkProviderCoreImports(generator, "cli/commands/types.ts")
    ).toEqual([]);
    expect(
      checkProviderCoreImports(generator, "product/mapping.ts")
    ).toHaveLength(1);
    expect(
      checkCommerceDomainImports(generator, "catalog/model.ts")
    ).toHaveLength(1);
    expect(
      checkCommerceDomainImports(
        ["./product-model.json"],
        "catalog/product-model.ts"
      )
    ).toEqual([]);
    expect(
      checkCommerceDomainImports(
        ["../catalog/product-model"],
        "product/selection.ts"
      )
    ).toEqual([]);
  });

  it("allows provider checkout framework bindings while keeping provider cart adapters on domain entry points", () => {
    const imports = [
      "@repo/commerce-core/runtime/bindings",
      "@repo/commerce-core/runtime/make-commerce-base-app",
    ];
    expect(checkProviderCoreImports(imports, "checkout/bindings.ts")).toEqual(
      []
    );
    expect(checkProviderCoreImports(imports, "cart/carts.ts")).toHaveLength(2);
    expect(
      checkProviderCoreImports(
        ["@repo/commerce-core/product/product-detail"],
        "checkout/checkout-page.tsx"
      )
    ).toHaveLength(1);
  });

  it("allows transport contracts only within provider HTTP adapters", () => {
    const imports = [
      "@repo/commerce-core/cart/public-state",
      "@repo/commerce-core/http/cart-api",
      "@repo/commerce-core/http/commerce-request",
      "@repo/commerce-core/http/product-api",
      "@repo/commerce-core/http/order-api",
      "@repo/commerce-core/lib/cart/utils/anonymous-cart-cookies",
      "@repo/commerce-core/runtime/commerce-request",
      "@repo/commerce-core/runtime/make-commerce-base-app",
    ];
    expect(checkProviderCoreImports(imports, "http/runtime.ts")).toEqual([]);
    expect(checkProviderCoreImports(imports, "cart/carts.ts")).toHaveLength(
      imports.length
    );
    expect(
      checkProviderCoreImports(
        ["@repo/commerce-core/product/product-detail"],
        "http/runtime.ts"
      )
    ).toHaveLength(1);
  });

  it("allows background order assembly to compose domain programs and its email renderer", () => {
    expect(
      checkProviderCoreImports(
        [
          "@repo/commerce-core/lib/orders/process-order",
          "@repo/commerce-core/lib/orders/process-order",
          "@repo/commerce-core/orders/emails",
        ],
        "orders/workflow-runtime.ts"
      )
    ).toEqual([]);
    expect(
      checkProviderCoreImports(
        ["@repo/commerce-core/orders/emails"],
        "orders/processing.ts"
      )
    ).toHaveLength(1);
  });

  it("keeps fulfillment HTTP assembly separate from its native domain adapter", () => {
    const imports = [
      "@repo/commerce-core/fulfillment/authentication",
      "@repo/commerce-core/fulfillment/http",
    ];
    expect(checkProviderCoreImports(imports, "fulfillment/http.ts")).toEqual(
      []
    );
    expect(
      checkProviderCoreImports(imports, "fulfillment/fulfillment.ts")
    ).toHaveLength(2);
    expect(
      checkProviderCoreImports(
        ["@repo/commerce-core/fulfillment/admin/page"],
        "fulfillment/http.ts"
      )
    ).toHaveLength(1);
    expect(
      checkCommerceDomainImports(
        ["./model", "./permissions", "../domain/order-identity"],
        "fulfillment/service.ts"
      )
    ).toEqual([]);
    expect(
      checkCommerceDomainImports(imports, "fulfillment/service.ts")
    ).toHaveLength(2);
  });

  it("allows shared storefront UI while keeping optional features outside core", () => {
    expect(
      checkCommerceCoreDependencies(["next", "react", "@repo/design-system"])
    ).toStrictEqual([]);
    expect(
      checkCommerceCoreDependencies([
        "@repo/commerce-b2b",
        "@repo/commerce-checkout",
      ])
    ).toStrictEqual([
      "@repo/commerce-core must not depend on @repo/commerce-b2b",
      "@repo/commerce-core must not depend on @repo/commerce-checkout",
    ]);
  });

  it("allows company UI without selecting providers or other features", () => {
    expect(
      checkCommerceB2BDependencies([
        "effect",
        "next",
        "@repo/commerce-core",
        "@repo/auth-contract",
      ])
    ).toStrictEqual([]);
    expect(
      checkCommerceB2BDependencies([
        "@repo/commerce-commercetools",
        "@repo/auth-workos",
      ])
    ).toStrictEqual([
      "@repo/commerce-b2b must not depend on @repo/commerce-commercetools",
      "@repo/commerce-b2b must not depend on @repo/auth-workos",
    ]);
  });

  it("inspects physical and linked source files regardless of Git tracking", () => {
    const files = repositoryFiles(repoRoot);
    expect(files).toContain(
      nodePath.resolve(
        repoRoot,
        "packages/commerce-b2b/services/customer-account-members.ts"
      )
    );
    expect(files).toContain(
      nodePath.resolve(repoRoot, "packages/commerce-core/package.json")
    );
    expect(files.some((file) => file.includes("/node_modules/"))).toBeFalsy();
  });

  it("accepts the repository's configured commerce boundary", () => {
    expect(checkCommerceBoundaries(repoRoot)).toStrictEqual([]);
  });

  it("recognizes static, side-effect, dynamic, and CommonJS imports", () => {
    expect(
      extractImportSpecifiers(`
        import { one } from "one";
        import "two";
        export { three } from "three";
        const four = import("four");
        const five = require("five");
      `)
    ).toStrictEqual(["one", "three", "two", "four", "five"]);
  });

  it("rejects forbidden package subpaths in generated artifacts", () => {
    const wonkaSubpath = ["wonka", "lib", "wonka"].join("/");
    expect(
      checkGeneratedProductAttributesSource(
        `export { pipe } from "${wonkaSubpath}";`,
        "/repo/packages/commerce-core/product/generated/attributes.ts",
        "/repo/packages/commerce-core"
      )
    ).toContain(
      `product/generated/attributes.ts imports non-core module ${wonkaSubpath}`
    );
  });

  it("requires package-owned actions to use the application runtime alias", () => {
    expect(
      checkApplicationRuntimeBindingSource(
        'import { CommerceActions } from "../bindings";',
        "customer-account/actions.ts"
      )
    ).toContain(
      "customer-account/actions.ts must import the application-selected @repo/commerce-core/bindings binding"
    );
    expect(
      checkApplicationRuntimeBindingSource(
        'import { CommerceActions } from "@repo/commerce-core/bindings";',
        "customer-account/actions.ts"
      )
    ).toStrictEqual([]);
  });
});
