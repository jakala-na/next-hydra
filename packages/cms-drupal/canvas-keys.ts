import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

/** Public media origin: next-config explicitly exposes this SDK-named value. */
export const canvasMediaKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    emptyStringAsUndefined: true,
    runtimeEnvStrict: { CANVAS_SITE_URL: process.env.CANVAS_SITE_URL },
    shared: { CANVAS_SITE_URL: z.string().url().optional() },
  });

export const canvasBuildKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    emptyStringAsUndefined: true,
    runtimeEnvStrict: {
      CANVAS_SITE_URL: process.env.CANVAS_SITE_URL,
      DRUPAL_BASE_URL: process.env.DRUPAL_BASE_URL,
      DRUPAL_PUBLIC_FILES_URL: process.env.DRUPAL_PUBLIC_FILES_URL,
      NODE_ENV: process.env.NODE_ENV,
    },
    server: {
      CANVAS_SITE_URL: z.string().url().optional(),
      DRUPAL_BASE_URL: z.string().url().optional(),
      DRUPAL_PUBLIC_FILES_URL: z.string().url().optional(),
      NODE_ENV: z.string().optional(),
    },
  });

export const canvasPreviewKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      CANVAS_COMPONENT_MANIFEST_JSON:
        process.env.CANVAS_COMPONENT_MANIFEST_JSON,
      CANVAS_PROJECT_ROOT: process.env.CANVAS_PROJECT_ROOT,
      NODE_ENV: process.env.NODE_ENV,
    },
    server: {
      CANVAS_COMPONENT_MANIFEST_JSON: z.string().optional(),
      CANVAS_PROJECT_ROOT: z.string().optional(),
      NODE_ENV: z.string().optional(),
    },
  });
