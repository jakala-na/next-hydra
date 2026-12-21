import type { NextConfig } from "next";

export const withCMS = (config: NextConfig): NextConfig => ({
  ...config,
  allowedDevOrigins: [
    ...(config.allowedDevOrigins ?? []),
    "app.contentful.com",
  ],
  images: {
    ...config.images,
    remotePatterns: [
      ...(config.images?.remotePatterns ?? []),
      { hostname: "images.ctfassets.net", protocol: "https" },
    ],
  },
});
