import withBundleAnalyzer from "@next/bundle-analyzer";
import type { NextConfig } from "next";

import { publishedCacheLife } from "./cache-life";
import { buildKeys, cmsCacheKeys, developmentKeys } from "./keys";

const otelRegex = /@opentelemetry\/instrumentation/u;

const build = buildKeys();
const development = developmentKeys();
const { CMS_CACHE_MODE: cmsCacheMode } = cmsCacheKeys();
const developmentOrigins = () => [
  ...new Set(
    [
      development.NEXT_PUBLIC_WEB_URL,
      development.PORTLESS_URL,
      development.PORTLESS_NGROK_URL,
      development.PORTLESS_TAILSCALE_URL,
    ].flatMap((origin) => {
      if (origin === undefined) {
        return [];
      }
      const url = URL.parse(origin);
      return url && (url.protocol === "http:" || url.protocol === "https:")
        ? [url.hostname]
        : [];
    })
  ),
];

export const baseConfig: NextConfig = {
  cacheComponents: true,
  cacheLife: { cms: publishedCacheLife(cmsCacheMode) },
  // Report the mode selected at build time even if runtime variables change.
  env: { CMS_CACHE_MODE: cmsCacheMode },
  experimental: {
    useTypeScriptCli: true,
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        hostname: "img.clerk.com",
        protocol: "https",
      },
      {
        hostname: "storage.googleapis.com",
        protocol: "https",
      },
    ],
  },
  logging: {
    browserToTerminal: true,
    fetches: {
      fullUrl: true,
    },
  },

  transpilePackages: ["@repo/observability"],
  typedRoutes: true,
  typescript: {
    ignoreBuildErrors: true,
  },

  webpack(webpackConfig: { ignoreWarnings?: { module: RegExp }[] }) {
    webpackConfig.ignoreWarnings = [{ module: otelRegex }];

    return webpackConfig;
  },
};

// The reference web application includes analytics; backend applications use
// baseConfig and do not expose the analytics ingestion proxy.
export const config: NextConfig = {
  ...baseConfig,
  allowedDevOrigins: developmentOrigins(),
  // oxlint-disable-next-line require-await -- Next requires rewrites to be async.
  async rewrites() {
    return [
      {
        destination: "https://us-assets.i.posthog.com/static/:path*",
        source: "/ingest/static/:path*",
      },
      {
        destination: "https://us.i.posthog.com/:path*",
        source: "/ingest/:path*",
      },
      {
        destination: "https://us.i.posthog.com/decide",
        source: "/ingest/decide",
      },
    ];
  },
  skipTrailingSlashRedirect: true,
};

export const withAnalyzer = withBundleAnalyzer({
  enabled: build.ANALYZE === "true",
});
