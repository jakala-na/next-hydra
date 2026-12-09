import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";
import { pathToFileURL } from "node:url";

import { Schema } from "effect";
import { describe, expect, it } from "vitest";

const repoRoot = nodePath.resolve(import.meta.dirname, "../../..");

describe("Application runtime imports", () => {
  it("rejects relative runtime value imports across composition rules while allowing types and factories", () => {
    const directory = mkdtempSync(nodePath.join(tmpdir(), "runtime-imports-"));
    const rejected = {
      "packages/commerce-b2b/customer-account/invitation.ts":
        'import { CommerceActions } from "../invitation-bindings";',
      "packages/commerce-b2b/orders/detail.ts":
        'import { NextCommerce as runtime } from "../bindings.ts";',
      "packages/commerce-b2b/orders/runtime.ts": 'export * from "../bindings";',
      "packages/commerce-b2c/orders/listing.ts":
        'import { NextCommerce } from "../bindings";',
      "packages/commerce-checkout/checkout/actions.ts":
        'import { Actions } from "../bindings";',
      "packages/commerce-commercetools/checkout/page.ts":
        'import * as runtime from "./bindings";',
      "packages/commerce-core/cart/actions.ts":
        'export { NextCommerce } from "../bindings";',
      "packages/commerce-shopify/customer-account/page.ts":
        'import { type NextCommerceRequestError, NextCommerce } from "./bindings";',
    };
    const allowed = {
      "apps/web/lib/commerce-runtime.ts":
        'import { AppRuntime } from "./app-runtime";',
      "packages/commerce-b2c/orders/page.ts":
        'import { NextCommerce } from "@repo/commerce-b2c/bindings";',
      "packages/commerce-checkout/checkout/procedures.ts":
        'import { type CommerceActionClient } from "../bindings";',
      "packages/commerce-core/bindings.ts":
        'import { unconfiguredNextCommerceBinding } from "./runtime/bindings";',
      "packages/commerce-core/cart/procedures.ts":
        'import type { CommerceActionClient } from "../bindings";',
      "packages/commerce-shopify/company/policy.ts":
        'import { ShopifyPurchasingPolicyBindings } from "./purchasing-policy-bindings";',
    };
    try {
      for (const [file, source] of Object.entries({
        ...rejected,
        ...allowed,
      })) {
        const target = nodePath.join(directory, file);
        mkdirSync(nodePath.dirname(target), { recursive: true });
        writeFileSync(target, source);
      }
      const configuration = pathToFileURL(
        nodePath.join(repoRoot, "tools/oxlint/commerce-boundaries.ts")
      ).href;
      writeFileSync(
        nodePath.join(directory, "oxlint.config.ts"),
        `import { commerceImportBoundaryConfig } from ${JSON.stringify(configuration)};\nexport default commerceImportBoundaryConfig;\n`
      );
      const result = spawnSync(
        nodePath.join(repoRoot, "node_modules/.bin/oxlint"),
        [
          "--allow",
          "correctness",
          "--config",
          "oxlint.config.ts",
          "--format",
          "json",
          "apps",
          "packages",
        ],
        { cwd: directory, encoding: "utf-8" }
      );
      expect(result.status).toBe(1);
      const report = Schema.decodeSync(
        Schema.fromJsonString(
          Schema.Struct({
            diagnostics: Schema.Array(
              Schema.Struct({ code: Schema.String, filename: Schema.String })
            ),
          })
        )
      )(result.stdout);
      expect(
        report.diagnostics.every((entry) =>
          entry.code.includes("no-restricted-imports")
        )
      ).toBeTruthy();
      const rejectedFiles = new Set(
        report.diagnostics.map((entry) =>
          nodePath.relative(
            directory,
            nodePath.resolve(directory, entry.filename)
          )
        )
      );
      expect(rejectedFiles).toEqual(new Set(Object.keys(rejected)));
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });
});
