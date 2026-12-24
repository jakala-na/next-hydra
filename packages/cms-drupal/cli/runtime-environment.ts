import { runtimeEnvironmentManifestFromSchema } from "@repo/cli-core/runtime-environment";
import { Config, Schema } from "effect";

const drupalRuntimeEnvironmentSchema = {
  DRUPAL_BASE_URL: Schema.String,
  DRUPAL_PREVIEWER_CLIENT_ID: Schema.String,
  DRUPAL_PREVIEWER_CLIENT_SECRET: Schema.Redacted(Schema.String),
  DRUPAL_VIEWER_CLIENT_ID: Schema.String,
  DRUPAL_VIEWER_CLIENT_SECRET: Schema.Redacted(Schema.String),
  REVALIDATION_SECRET: Schema.Redacted(Schema.String),
} as const;

export const drupalRuntimeEnvironmentManifest =
  runtimeEnvironmentManifestFromSchema(drupalRuntimeEnvironmentSchema, ["web"]);

/** The DDEV installer writes these values for the application. */
export const readDrupalRuntimeEnvironment = Config.all({
  DRUPAL_BASE_URL: Config.NonEmptyString("DRUPAL_BASE_URL"),
  DRUPAL_PREVIEWER_CLIENT_ID: Config.NonEmptyString(
    "DRUPAL_PREVIEWER_CLIENT_ID"
  ),
  DRUPAL_PREVIEWER_CLIENT_SECRET: Config.Redacted(
    "DRUPAL_PREVIEWER_CLIENT_SECRET"
  ),
  DRUPAL_VIEWER_CLIENT_ID: Config.NonEmptyString("DRUPAL_VIEWER_CLIENT_ID"),
  DRUPAL_VIEWER_CLIENT_SECRET: Config.Redacted("DRUPAL_VIEWER_CLIENT_SECRET"),
  REVALIDATION_SECRET: Config.Redacted("REVALIDATION_SECRET"),
});

const LOCAL_HOST_PATTERN =
  /^(?:localhost|.+\.localhost|.+\.ddev\.site|127(?:\.\d{1,3}){3}|\[::1\])$/iu;

/**
 * A DDEV install is reachable only from this machine, so a hosted application
 * needs an explicit public origin that routes to it.
 */
export const drupalPublicOrigin = (
  value: string,
  destination: "local" | "vercel"
): string | Error => {
  const url = URL.parse(value);
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.pathname !== "/" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return new Error("Use an HTTP(S) origin without a path for --base-url");
  }
  if (
    destination === "vercel" &&
    (url.protocol !== "https:" || LOCAL_HOST_PATTERN.test(url.hostname))
  ) {
    return new Error(
      "Vercel deployments need a public HTTPS --base-url that routes to this Drupal site"
    );
  }
  return url.origin;
};
