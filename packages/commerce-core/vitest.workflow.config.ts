import path from "node:path";

import { workflow } from "@workflow/vitest";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [workflow({ rootDir: path.resolve(".cache/order-workflow-tests") })],
  test: {
    include: ["orders/testing/order-workflow.integration.ts"],
    testTimeout: 30_000,
  },
});
