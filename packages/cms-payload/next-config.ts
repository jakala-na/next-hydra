import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";

import { publicBucketRoot } from "./keys";

export const withCMS = (config: NextConfig): NextConfig => {
  const bucket =
    process.env.PAYLOAD_STORAGE === "s3" && process.env.S3_PUBLIC_URL
      ? publicBucketRoot.parse(process.env.S3_PUBLIC_URL)
      : undefined;
  const publicURL = process.env.PAYLOAD_PUBLIC_URL
    ? new URL(process.env.PAYLOAD_PUBLIC_URL)
    : undefined;
  return withPayload({
    ...config,
    // file-type loads strtok3's Node entry dynamically for uploads staged on disk.
    // The default trace only includes the in-memory tokenizer.
    outputFileTracingIncludes: {
      ...config.outputFileTracingIncludes,
      "/api/cms/**": [
        ...(config.outputFileTracingIncludes?.["/api/cms/**"] ?? []),
        "../../node_modules/.pnpm/strtok3@*/node_modules/strtok3/lib/*.js",
      ],
    },
    images: {
      ...config.images,
      remotePatterns: [
        ...(config.images?.remotePatterns ?? []),
        ...(bucket ? [new URL(`${bucket}/**`)] : []),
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
