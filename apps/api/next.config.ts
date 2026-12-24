import { baseConfig, withAnalyzer } from "@repo/next-config";
import { configurePortlessEnvironment } from "@repo/next-config/portless";
import { withLogging, withSentry } from "@repo/observability/next-config";
import { withWorkflow } from "workflow/next";

configurePortlessEnvironment("api");
process.env.WORKFLOW_LOCAL_DATA_DIR ??= ".workflow-data";

export default withWorkflow(withAnalyzer(withSentry(withLogging(baseConfig))));
