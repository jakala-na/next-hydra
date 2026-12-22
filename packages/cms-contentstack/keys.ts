import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

const server = {
  CONTENTSTACK_API_KEY: z.string(),
  CONTENTSTACK_BRANCH: z.string().min(1),
  CONTENTSTACK_DELIVERY_TOKEN: z.string().startsWith("cs"),
  CONTENTSTACK_ENVIRONMENT: z.string(),
  CONTENTSTACK_GRAPHQL_HOST_NAME: z.string(),
  CONTENTSTACK_LIVE_PREVIEW_HOST_NAME: z.string(),
  CONTENTSTACK_PREVIEW_TOKEN: z.string().startsWith("cs"),
  CONTENTSTACK_REGION: z.string(),
};

export const keys = () =>
  createEnv({
    client: {
      NEXT_PUBLIC_CONTENTSTACK_API_KEY: z.string(),
      NEXT_PUBLIC_CONTENTSTACK_ENVIRONMENT: z.string(),
    },
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      CONTENTSTACK_API_KEY: process.env.CONTENTSTACK_API_KEY,
      CONTENTSTACK_BRANCH: process.env.CONTENTSTACK_BRANCH ?? "main",
      CONTENTSTACK_DELIVERY_TOKEN: process.env.CONTENTSTACK_DELIVERY_TOKEN,
      CONTENTSTACK_ENVIRONMENT: process.env.CONTENTSTACK_ENVIRONMENT,
      CONTENTSTACK_GRAPHQL_HOST_NAME:
        process.env.CONTENTSTACK_GRAPHQL_HOST_NAME ??
        "graphql.contentstack.com",
      CONTENTSTACK_LIVE_PREVIEW_HOST_NAME:
        process.env.CONTENTSTACK_LIVE_PREVIEW_HOST_NAME ??
        "graphql-preview.contentstack.com",
      CONTENTSTACK_PREVIEW_TOKEN: process.env.CONTENTSTACK_PREVIEW_TOKEN,
      CONTENTSTACK_REGION: process.env.CONTENTSTACK_REGION ?? "NA",
      NEXT_PUBLIC_CONTENTSTACK_API_KEY:
        process.env.NEXT_PUBLIC_CONTENTSTACK_API_KEY,
      NEXT_PUBLIC_CONTENTSTACK_ENVIRONMENT:
        process.env.NEXT_PUBLIC_CONTENTSTACK_ENVIRONMENT,
    },
    server,
  });

/** Regional endpoints do not require stack credentials. */
export const regionKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: { CONTENTSTACK_REGION: process.env.CONTENTSTACK_REGION },
    server: { CONTENTSTACK_REGION: server.CONTENTSTACK_REGION.default("NA") },
  });

/** Schema generation needs delivery access only. */
export const deliveryKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      CONTENTSTACK_API_KEY: process.env.CONTENTSTACK_API_KEY,
      CONTENTSTACK_DELIVERY_TOKEN: process.env.CONTENTSTACK_DELIVERY_TOKEN,
      CONTENTSTACK_ENVIRONMENT: process.env.CONTENTSTACK_ENVIRONMENT,
      CONTENTSTACK_GRAPHQL_HOST_NAME:
        process.env.CONTENTSTACK_GRAPHQL_HOST_NAME,
    },
    server: {
      CONTENTSTACK_API_KEY: server.CONTENTSTACK_API_KEY.min(1),
      CONTENTSTACK_DELIVERY_TOKEN: server.CONTENTSTACK_DELIVERY_TOKEN,
      CONTENTSTACK_ENVIRONMENT: server.CONTENTSTACK_ENVIRONMENT.min(1),
      CONTENTSTACK_GRAPHQL_HOST_NAME:
        server.CONTENTSTACK_GRAPHQL_HOST_NAME.default(
          "graphql.contentstack.com"
        ),
    },
  });

// Webhook authentication must work independently of preview and editor setup.
// Missing webhook credentials disable this receiver.
export const webhookKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      CONTENTSTACK_API_KEY: process.env.CONTENTSTACK_API_KEY,
      CONTENTSTACK_BRANCH: process.env.CONTENTSTACK_BRANCH,
      CONTENTSTACK_DELIVERY_TOKEN: process.env.CONTENTSTACK_DELIVERY_TOKEN,
      CONTENTSTACK_ENVIRONMENT: process.env.CONTENTSTACK_ENVIRONMENT,
      CONTENTSTACK_REGION: process.env.CONTENTSTACK_REGION,
      CONTENTSTACK_SIGNING_PUBLIC_KEY:
        process.env.CONTENTSTACK_SIGNING_PUBLIC_KEY,
    },
    server: {
      CONTENTSTACK_API_KEY: z.string().optional(),
      CONTENTSTACK_BRANCH: z.string().optional(),
      CONTENTSTACK_DELIVERY_TOKEN: z.string().optional(),
      CONTENTSTACK_ENVIRONMENT: z.string().optional(),
      CONTENTSTACK_REGION: z.string().optional(),
      CONTENTSTACK_SIGNING_PUBLIC_KEY: z.string().optional(),
    },
  });

export type WebhookKeys = Partial<ReturnType<typeof webhookKeys>>;
