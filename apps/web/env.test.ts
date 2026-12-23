// @vitest-environment node

import { describe, expect, it } from "vitest";

import { webServerEnvSchema } from "./env-schema";

describe("Web environment schema", () => {
  it("reads a shared revalidation secret", () => {
    expect(
      webServerEnvSchema.parse({
        REVALIDATION_SECRET: "a-secure-shared-revalidation-secret-value",
      }).REVALIDATION_SECRET
    ).toBe("a-secure-shared-revalidation-secret-value");
  });

  it("rejects a short revalidation secret", () => {
    expect(() =>
      webServerEnvSchema.parse({
        REVALIDATION_SECRET: "too-short",
      })
    ).toThrow(/REVALIDATION_SECRET/u);
  });
});
