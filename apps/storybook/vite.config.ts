import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";

export default defineConfig({
  define: {
    global: "globalThis",
  },
  json: {
    stringify: true,
  },
  resolve: {
    alias: {
      "@repo": fileURLToPath(new URL("../../packages", import.meta.url)),
    },
  },
});
