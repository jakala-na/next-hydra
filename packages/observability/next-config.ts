import { withLogtail } from "@logtail/next";
import { withSentryConfig } from "@sentry/nextjs";
import type { NextConfig } from "next";

import { keys } from "./keys";

export const sentryConfig: Parameters<typeof withSentryConfig>[1] = {
  authToken: keys().SENTRY_AUTH_TOKEN,
  org: keys().SENTRY_ORG,
  project: keys().SENTRY_PROJECT,

  // Print Sentry build plugin logs, including source map upload diagnostics.
  silent: false,

  /*
   * Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
   * This can increase your server load as well as your hosting bill.
   * Note: Check that the configured route will not match with your Next.js middleware, otherwise reporting of client-
   * side errors will fail.
   */
  tunnelRoute: "/monitoring",

  webpack: {
    /*
     * Enables automatic instrumentation of Vercel Cron Monitors. (Does not yet work with App Router route handlers.)
     * See the following for more information:
     * https://docs.sentry.io/product/crons/
     * https://vercel.com/docs/cron-jobs
     */
    automaticVercelMonitors: true,

    // Automatically tree-shake Sentry logger statements to reduce bundle size
    treeshake: { removeDebugLogging: true },
  },

  /*
   * For all available options, see:
   * https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/
   */

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,
};

/** Uploads source maps for Vercel deployments. */
export const withSentry = (sourceConfig: NextConfig): NextConfig => {
  // oxlint-disable-next-line effecttsgo/process-env -- Next.js reads synchronous configuration before application services exist.
  if (!process.env.VERCEL) {
    return sourceConfig;
  }
  const configWithTranspile = {
    ...sourceConfig,
    transpilePackages: [
      ...(sourceConfig.transpilePackages ?? []),
      "@sentry/nextjs",
    ],
  };

  return withSentryConfig(configWithTranspile, sentryConfig);
};

export const withLogging = (config: NextConfig): NextConfig =>
  withLogtail(config);
