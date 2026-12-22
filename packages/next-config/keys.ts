import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

// Config loading and authenticated callbacks share the same cache policy.
export const cmsCacheKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    emptyStringAsUndefined: true,
    runtimeEnvStrict: { CMS_CACHE_MODE: process.env.CMS_CACHE_MODE },
    server: { CMS_CACHE_MODE: z.enum(["timed", "webhook"]).default("timed") },
  });

// Type generation loads Next config without a provisioned web environment.
export const buildKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      ANALYZE: process.env.ANALYZE,
    },
    server: {
      ANALYZE: z.string().optional(),
    },
  });

export const keys = () =>
  createEnv({
    client: {
      NEXT_PUBLIC_WEB_URL: z.string().url(),
    },
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      NEXT_PUBLIC_WEB_URL: process.env.NEXT_PUBLIC_WEB_URL,
      NEXT_RUNTIME: process.env.NEXT_RUNTIME,
    },
    server: {
      // Added by Vercel
      NEXT_RUNTIME: z.enum(["nodejs", "edge"]).optional(),
    },
  });

/** Optional fallback for registration calls without a private API binding. */
export const apiKeys = () =>
  createEnv({
    client: { NEXT_PUBLIC_API_URL: z.string().url().optional() },
    clientPrefix: "NEXT_PUBLIC_",
    emptyStringAsUndefined: true,
    runtimeEnvStrict: { NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL },
  });

const relatedProjectsSchema = z.array(
  z.object({
    preview: z
      .object({
        branch: z.string().optional(),
        customEnvironment: z.string().optional(),
      })
      .optional(),
    production: z
      .object({ alias: z.string().optional(), url: z.string().optional() })
      .optional(),
    project: z.object({ id: z.string() }),
  })
);

/** Resolve only configured Git preview links. Production keeps its explicit origin. */
export function relatedPreviewOrigin(
  projectIdKey: "RELATED_API_PROJECT_ID" | "RELATED_WEB_PROJECT_ID",
  environment?: Readonly<Record<string, string | undefined>>
): string | undefined {
  const source = environment ?? {
    RELATED_API_PROJECT_ID: process.env.RELATED_API_PROJECT_ID,
    RELATED_WEB_PROJECT_ID: process.env.RELATED_WEB_PROJECT_ID,
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_RELATED_PROJECTS: process.env.VERCEL_RELATED_PROJECTS,
  };
  const id = source[projectIdKey];
  if (source.VERCEL_ENV !== "preview" || !id) {
    return undefined;
  }

  let projects: unknown;
  try {
    projects = JSON.parse(source.VERCEL_RELATED_PROJECTS ?? "null");
  } catch {
    throw new Error("Invalid Vercel Related Projects configuration.");
  }
  const decoded = relatedProjectsSchema.safeParse(projects);
  const related = decoded.success
    ? decoded.data.find(({ project }) => project.id === id)
    : undefined;
  const host = related?.preview?.customEnvironment ?? related?.preview?.branch;
  if (
    !host ||
    !/^[a-z\d.-]+\.[a-z\d]+$/iu.test(host) ||
    host.toLowerCase() === related?.production?.alias?.toLowerCase() ||
    host.toLowerCase() === related?.production?.url?.toLowerCase()
  ) {
    throw new Error(`No matching Vercel preview host for ${projectIdKey}.`);
  }
  return `https://${host}`;
}

// Unset or malformed optional development origins do not enable a host.
const developmentUrl = z
  .string()
  .url()
  .regex(/^https?:\/\//u)
  .optional()
  .catch(undefined);

export const developmentKeys = () =>
  createEnv({
    client: { NEXT_PUBLIC_WEB_URL: developmentUrl },
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      NEXT_PUBLIC_WEB_URL: process.env.NEXT_PUBLIC_WEB_URL,
      PORTLESS_NGROK_URL: process.env.PORTLESS_NGROK_URL,
      PORTLESS_TAILSCALE_URL: process.env.PORTLESS_TAILSCALE_URL,
      PORTLESS_URL: process.env.PORTLESS_URL,
    },
    server: {
      PORTLESS_NGROK_URL: developmentUrl,
      PORTLESS_TAILSCALE_URL: developmentUrl,
      PORTLESS_URL: developmentUrl,
    },
  });

export const portlessKeys = () =>
  createEnv({
    client: { NEXT_PUBLIC_API_URL: z.string().optional() },
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
      PORTLESS_AUTO_ENV: process.env.PORTLESS_AUTO_ENV,
      PORTLESS_URL: process.env.PORTLESS_URL,
    },
    server: {
      PORTLESS_AUTO_ENV: z.string().optional(),
      PORTLESS_URL: developmentUrl,
    },
  });
