import { withCMS } from "@repo/cms/next-config";
/*{% echo imports %}*/
import { withI18n } from "@repo/i18n/next-config";
import { config, withAnalyzer } from "@repo/next-config";
import { configurePortlessEnvironment } from "@repo/next-config/portless";
import { withLogging, withSentry } from "@repo/observability/next-config";

configurePortlessEnvironment("web");

const nextConfig = withAnalyzer(
  withSentry(withLogging({ ...config, partialPrefetching: true }))
);

// Keep the final wrapper's closing template marker before the statement terminator.
// oxfmt-ignore
export default (
  /*{% echo slots.finalConfiguration.open %}*/ withCMS(
    /*{% echo slots.configuration.open %}*/ withI18n(
      nextConfig
    ) /*{% echo slots.configuration.close %}*/
  ) /*{% echo slots.finalConfiguration.close %}*/
);
