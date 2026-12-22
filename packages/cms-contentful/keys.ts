import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

const delivery = {
  CONTENTFUL_DELIVERY_TOKEN: z.string().min(1),
  CONTENTFUL_ENVIRONMENT: z.string().min(1).default("master"),
  CONTENTFUL_SPACE_ID: z.string().min(1),
};

export const deliveryKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      CONTENTFUL_DELIVERY_TOKEN: process.env.CONTENTFUL_DELIVERY_TOKEN,
      CONTENTFUL_ENVIRONMENT: process.env.CONTENTFUL_ENVIRONMENT,
      CONTENTFUL_SPACE_ID: process.env.CONTENTFUL_SPACE_ID,
    },
    server: delivery,
  });

export const previewPathKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: { CMS_HOMEPAGE_SLUG: process.env.CMS_HOMEPAGE_SLUG },
    server: { CMS_HOMEPAGE_SLUG: z.string().trim().min(1).default("/") },
  });

export const keys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      CONTENTFUL_DELIVERY_TOKEN: process.env.CONTENTFUL_DELIVERY_TOKEN,
      CONTENTFUL_ENVIRONMENT: process.env.CONTENTFUL_ENVIRONMENT,
      CONTENTFUL_PREVIEW_SECRET: process.env.CONTENTFUL_PREVIEW_SECRET,
      CONTENTFUL_PREVIEW_TOKEN: process.env.CONTENTFUL_PREVIEW_TOKEN,
      CONTENTFUL_SPACE_ID: process.env.CONTENTFUL_SPACE_ID,
    },
    server: {
      ...delivery,
      CONTENTFUL_PREVIEW_SECRET: z.string().min(32).optional(),
      CONTENTFUL_PREVIEW_TOKEN: z.string().min(1).optional(),
    },
  });

// Webhook authentication must work independently of preview and editor setup.
// Missing webhook credentials disable this receiver.
export const webhookKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      CONTENTFUL_DELIVERY_TOKEN: process.env.CONTENTFUL_DELIVERY_TOKEN,
      CONTENTFUL_ENVIRONMENT: process.env.CONTENTFUL_ENVIRONMENT,
      CONTENTFUL_SPACE_ID: process.env.CONTENTFUL_SPACE_ID,
      CONTENTFUL_WEBHOOK_SIGNING_SECRET:
        process.env.CONTENTFUL_WEBHOOK_SIGNING_SECRET,
    },
    server: {
      CONTENTFUL_DELIVERY_TOKEN: z.string().optional(),
      CONTENTFUL_ENVIRONMENT: z.string().optional(),
      CONTENTFUL_SPACE_ID: z.string().optional(),
      CONTENTFUL_WEBHOOK_SIGNING_SECRET: z.string().optional(),
    },
  });

export type WebhookKeys = Partial<ReturnType<typeof webhookKeys>>;
