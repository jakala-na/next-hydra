import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: {
    // Resolve Next's extensionless imports through Vite, without mocking navigation.
    server: { deps: { inline: ["next-intl"] } },
  },
});
