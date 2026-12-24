import { serverOnlyShim, siteLocalization } from "@repo/testing";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      ...siteLocalization,
      "server-only": serverOnlyShim,
    },
  },
  test: {
    server: {
      deps: {
        // Resolve Next's extensionless imports through Vite, without mocking navigation.
        inline: ["next-intl", "@drupal-canvas/headless-next"],
      },
    },
  },
});
