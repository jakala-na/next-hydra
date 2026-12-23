import { withCanvas } from "@drupal-canvas/headless-next/config";
import { resolveFrameAncestors } from "@drupal-canvas/headless/server";
import type { NextConfig } from "next";

import { canvasBuildKeys } from "./canvas-keys";
import { canvasProjectRoot } from "./canvas-project";

export function withCMS(config: NextConfig) {
  // Type generation loads this file without a Drupal site. The application
  // validates its environment when it builds and runs.
  const env = canvasBuildKeys();
  if (!env.DRUPAL_BASE_URL) {
    return config;
  }
  const publicFilesUrl = env.DRUPAL_PUBLIC_FILES_URL
    ? new URL(env.DRUPAL_PUBLIC_FILES_URL)
    : undefined;
  const drupalUrl = new URL(env.DRUPAL_BASE_URL);
  const canvasSiteUrl = env.CANVAS_SITE_URL ?? drupalUrl.origin;
  const allowLocalDrupalImages =
    env.NODE_ENV === "development" && drupalUrl.hostname.endsWith(".ddev.site");
  const protocol = drupalUrl.protocol === "http:" ? "http" : "https";

  // headless-next resolves this while next.config runs in development. Keep
  // Drupal as the default and pass the validated value to the SDK.
  // oxlint-disable-next-line effecttsgo/process-env -- The Canvas SDK reads these through the process environment.
  Object.assign(process.env, {
    CANVAS_PROJECT_ROOT: canvasProjectRoot,
    CANVAS_SITE_URL: canvasSiteUrl,
  });

  // Embedded previews need access to development scripts as well as framing.
  const editorHostnames = resolveFrameAncestors()
    .split(/\s+/u)
    .filter((origin) => origin !== "'self'")
    .map((origin) => new URL(origin).hostname);

  const canvasOptions = {
    appRoot: process.cwd(),
    projectRoot: canvasProjectRoot,
  };

  return withCanvas(
    {
      ...config,
      allowedDevOrigins: [
        ...(config.allowedDevOrigins ?? []),
        drupalUrl.hostname,
        ...editorHostnames,
      ],
      env: {
        ...config.env,
        CANVAS_SITE_URL: canvasSiteUrl,
      },
      images: {
        ...config.images,
        dangerouslyAllowLocalIP:
          config.images?.dangerouslyAllowLocalIP ?? allowLocalDrupalImages,
        remotePatterns: [
          ...(config.images?.remotePatterns ?? []),
          ...(publicFilesUrl
            ? [
                {
                  hostname: publicFilesUrl.hostname,
                  pathname: `${publicFilesUrl.pathname.replace(/\/+$/u, "")}/**`,
                  port: publicFilesUrl.port,
                  protocol:
                    publicFilesUrl.protocol === "http:"
                      ? ("http" as const)
                      : ("https" as const),
                },
              ]
            : []),
          {
            hostname: drupalUrl.hostname,
            pathname: "/sites/default/files/**",
            port: drupalUrl.port,
            protocol,
          },
        ],
      },
    },
    canvasOptions
  );
}
