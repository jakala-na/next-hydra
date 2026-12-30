import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Resolve Next's extensionless navigation import through Vite.
    server: { deps: { inline: ["next-intl"] } },
  },
});
