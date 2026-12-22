import { z } from "zod";

const optionalUrl = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().url().optional()
);

const editorOrigin = z
  .string()
  .url()
  .regex(/^https?:\/\/[a-z0-9.-]+(?::[0-9]+)?\/?$/iu);

const schema = z.object({
  CANVAS_EDITOR_ORIGINS: z
    .string()
    .refine(
      (value) =>
        value
          .split(/[\s,]+/u)
          .filter(Boolean)
          .every((origin) => editorOrigin.safeParse(origin).success),
      "CANVAS_EDITOR_ORIGINS must contain exact HTTP(S) origins without paths or wildcards"
    )
    .optional(),
  CANVAS_SITE_URL: optionalUrl,
  DRUPAL_AUTH_URI: optionalUrl,
  DRUPAL_BASE_URL: z.string().url(),
  DRUPAL_GRAPHQL_URI: optionalUrl,
  DRUPAL_PREVIEWER_CLIENT_ID: z.string().min(1),
  DRUPAL_PREVIEWER_CLIENT_SECRET: z.string().min(1),
  DRUPAL_PUBLIC_FILES_URL: optionalUrl.refine(
    (value) => !value || /^https?:\/\/[^/?#*]+(?:\/[^?#*]*)?$/iu.test(value),
    "Expected an HTTP(S) file base URL without a query, fragment or wildcard"
  ),
  DRUPAL_VIEWER_CLIENT_ID: z.string().min(1),
  DRUPAL_VIEWER_CLIENT_SECRET: z.string().min(1),
});

// Keep this module free of T3 Env imports. In cached Drupal reads, the remote
// cache tracked the entire environment and fell back to a per-build key.
// Validate only the variables read by name, including intentionally empty values.
export function keys(): z.infer<typeof schema> {
  // An empty editor allowlist deliberately disables all editor origins.
  const parsed = schema.safeParse({
    CANVAS_EDITOR_ORIGINS: process.env.CANVAS_EDITOR_ORIGINS,
    CANVAS_SITE_URL: process.env.CANVAS_SITE_URL,
    DRUPAL_AUTH_URI: process.env.DRUPAL_AUTH_URI,
    DRUPAL_BASE_URL: process.env.DRUPAL_BASE_URL,
    DRUPAL_GRAPHQL_URI: process.env.DRUPAL_GRAPHQL_URI,
    DRUPAL_PREVIEWER_CLIENT_ID: process.env.DRUPAL_PREVIEWER_CLIENT_ID,
    DRUPAL_PREVIEWER_CLIENT_SECRET: process.env.DRUPAL_PREVIEWER_CLIENT_SECRET,
    DRUPAL_PUBLIC_FILES_URL: process.env.DRUPAL_PUBLIC_FILES_URL,
    DRUPAL_VIEWER_CLIENT_ID: process.env.DRUPAL_VIEWER_CLIENT_ID,
    DRUPAL_VIEWER_CLIENT_SECRET: process.env.DRUPAL_VIEWER_CLIENT_SECRET,
  });
  if (!parsed.success) {
    throw new Error("Invalid Drupal environment variables", {
      cause: parsed.error,
    });
  }
  return parsed.data;
}

export type DrupalKeys = ReturnType<typeof keys>;

export function getDrupalAuthUri(
  config: Pick<DrupalKeys, "DRUPAL_AUTH_URI" | "DRUPAL_BASE_URL">
): string {
  return (
    config.DRUPAL_AUTH_URI ??
    new URL("/oauth/token", config.DRUPAL_BASE_URL).toString()
  );
}

export function getDrupalGraphqlUri(
  config: Pick<DrupalKeys, "DRUPAL_GRAPHQL_URI" | "DRUPAL_BASE_URL">
): string {
  return (
    config.DRUPAL_GRAPHQL_URI ??
    new URL("/graphql", config.DRUPAL_BASE_URL).toString()
  );
}
