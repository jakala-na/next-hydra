import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";

export const withCMS = (config: NextConfig): NextConfig => {
  const publicURL = process.env.PAYLOAD_PUBLIC_URL
    ? new URL(process.env.PAYLOAD_PUBLIC_URL)
    : undefined;
  return withPayload({
    ...config,
    experimental: {
      ...config.experimental,
      // Next 16.3 reports incomplete parameter dependencies when Draft Mode
      // bypasses PPR. Keep concrete URL parameters in client cache keys.
      varyParams: false,
    },
    images: {
      ...config.images,
      remotePatterns: [
        ...(config.images?.remotePatterns ?? []),
        { hostname: "*.public.blob.vercel-storage.com", protocol: "https" },
        ...(publicURL
          ? [
              {
                hostname: publicURL.hostname,
                pathname: "/api/cms/media/**",
                port: publicURL.port,
                protocol:
                  publicURL.protocol === "https:"
                    ? ("https" as const)
                    : ("http" as const),
              },
            ]
          : []),
      ],
    },
  });
};
