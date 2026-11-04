/*{% echo imports %}*/
import { baseConfig, withAnalyzer } from "@repo/next-config";
import { withLogging, withSentry } from "@repo/observability/next-config";
import type { NextConfig } from "next";

import { env } from "@/env";

process.env.WORKFLOW_LOCAL_DATA_DIR ??= ".workflow-data";

let nextConfig: NextConfig = withLogging(baseConfig);

if (env.VERCEL) {
  nextConfig = withSentry(nextConfig);
}

if (env.ANALYZE === "true") {
  nextConfig = withAnalyzer(nextConfig);
}

const [configuration] = [
  /*{% echo slots.finalConfiguration.open %}*/
  nextConfig,
  /*{% echo slots.finalConfiguration.close %}*/
] as const;
export default configuration;
