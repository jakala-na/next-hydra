import { serverOnlyShim, siteLocalization } from "@repo/testing";
import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: { alias: { ...siteLocalization, "server-only": serverOnlyShim } },
  test: { server: { deps: { inline: ["next-intl"] } } },
});
