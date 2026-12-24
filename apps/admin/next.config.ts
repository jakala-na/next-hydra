import { config, withAnalyzer } from "@repo/next-config";
import { configurePortlessEnvironment } from "@repo/next-config/portless";
import { withLogging, withSentry } from "@repo/observability/next-config";
import type { NextConfig } from "next";

configurePortlessEnvironment("admin");

const adminConfig = {
  ...config,
  experimental: {
    ...config.experimental,
    authInterrupts: true,
  },
} satisfies NextConfig;

export default withAnalyzer(withSentry(withLogging(adminConfig)));
