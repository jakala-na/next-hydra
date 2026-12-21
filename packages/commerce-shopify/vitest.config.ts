import { serverOnlyShim, siteLocalization } from "@repo/testing";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { ...siteLocalization, "server-only": serverOnlyShim } },
  test: {
    include: ["**/*.test.ts"],
    server: { deps: { inline: ["next-intl"] } },
  },
});
