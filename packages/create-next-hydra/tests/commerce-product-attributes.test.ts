// @vitest-environment node

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { checkGeneratedProductAttributesSource } from "../src/commerce-boundaries.ts";

const commerceRoot = path.resolve(import.meta.dirname, "../../commerce-core");
const artifactPath = path.resolve(
  commerceRoot,
  "product/generated/attributes.ts"
);
const generatedArtifact = readFileSync(artifactPath, "utf-8");

describe("generated Product Attributes", () => {
  it("is provider-neutral core code", () => {
    expect(
      checkGeneratedProductAttributesSource(
        generatedArtifact,
        artifactPath,
        commerceRoot
      )
    ).toEqual([]);
  });

  it("rejects relative imports that escape the core package", () => {
    expect(
      checkGeneratedProductAttributesSource(
        'export { secret } from "../../../commerce-commercetools/secret";',
        artifactPath,
        commerceRoot
      )
    ).toContain(
      "product/generated/attributes.ts imports non-core module ../../../commerce-commercetools/secret"
    );
  });
});
