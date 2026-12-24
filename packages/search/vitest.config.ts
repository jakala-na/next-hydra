import baseConfig, { serverOnlyShim } from "@repo/testing";
import { defineConfig, mergeConfig } from "vitest/config";

export default mergeConfig(
  baseConfig,
  defineConfig({
    test: { server: { deps: { inline: ["next-intl"] } } },
    resolve: {
      alias: [{ find: "server-only", replacement: serverOnlyShim }],
    },
  })
);
