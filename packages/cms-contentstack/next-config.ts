import { getContentstackEndpoint } from "@contentstack/utils";
import type { NextConfig } from "next";

import { regionKeys } from "./keys";

export const withCMS = (config: NextConfig): NextConfig => {
  const region = regionKeys().CONTENTSTACK_REGION;
  const regionalImageEndpoint = getContentstackEndpoint(region, "images");
  const imageHosts = new Set(["images.contentstack.io"]);
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- The SDK returns one endpoint as text, or a map of them.
  if (typeof regionalImageEndpoint === "string") {
    imageHosts.add(new URL(regionalImageEndpoint).hostname);
  }

  return {
    ...config,
    allowedDevOrigins: [
      ...(config.allowedDevOrigins ?? []),
      "app.contentstack.com",
    ],
    images: {
      ...config.images,
      remotePatterns: [
        ...(config.images?.remotePatterns ?? []),
        ...Array.from(imageHosts, (hostname) => ({
          hostname,
          protocol: "https" as const,
        })),
      ],
    },
  };
};
