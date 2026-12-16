/*{% echo imports %}*/
import { baseConfig, withAnalyzer } from "@repo/next-config";
import { configurePortlessEnvironment } from "@repo/next-config/portless";
import { withLogging, withSentry } from "@repo/observability/next-config";

configurePortlessEnvironment("api");
process.env.WORKFLOW_LOCAL_DATA_DIR ??= ".workflow-data";

const nextConfig = withAnalyzer(withSentry(withLogging(baseConfig)));

const [configuration] = [
  /*{% echo slots.finalConfiguration.open %}*/
  nextConfig,
  /*{% echo slots.finalConfiguration.close %}*/
] as const;
export default configuration;
