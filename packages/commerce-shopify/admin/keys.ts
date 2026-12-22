import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

export interface ShopifyAdminEnvironment {
  readonly SHOPIFY_ADMIN_ACCESS_TOKEN?: string | undefined;
  readonly SHOPIFY_ADMIN_CLIENT_ID?: string | undefined;
  readonly SHOPIFY_ADMIN_CLIENT_SECRET?: string | undefined;
  readonly SHOPIFY_STORE_DOMAIN: string;
}

export const adminKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    emptyStringAsUndefined: true,
    runtimeEnvStrict: {
      SHOPIFY_ADMIN_ACCESS_TOKEN: process.env.SHOPIFY_ADMIN_ACCESS_TOKEN,
      SHOPIFY_ADMIN_CLIENT_ID: process.env.SHOPIFY_ADMIN_CLIENT_ID,
      SHOPIFY_ADMIN_CLIENT_SECRET: process.env.SHOPIFY_ADMIN_CLIENT_SECRET,
      SHOPIFY_STORE_DOMAIN: process.env.SHOPIFY_STORE_DOMAIN,
    },
    server: {
      SHOPIFY_ADMIN_ACCESS_TOKEN: z.string().min(1).optional(),
      SHOPIFY_ADMIN_CLIENT_ID: z.string().min(1).optional(),
      SHOPIFY_ADMIN_CLIENT_SECRET: z.string().min(1).optional(),
      SHOPIFY_STORE_DOMAIN: z
        .string()
        .regex(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/u),
    },
  });

export const purchasingPolicyKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      SHOPIFY_COMPANY_PURCHASING_POLICIES:
        process.env.SHOPIFY_COMPANY_PURCHASING_POLICIES,
    },
    server: {
      SHOPIFY_COMPANY_PURCHASING_POLICIES: z.string().default("[]"),
    },
  });

export const catalogKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      SHOPIFY_ADMIN_ACCESS_TOKEN: process.env.SHOPIFY_ADMIN_ACCESS_TOKEN,
      SHOPIFY_ADMIN_CLIENT_ID: process.env.SHOPIFY_ADMIN_CLIENT_ID,
      SHOPIFY_ADMIN_CLIENT_SECRET: process.env.SHOPIFY_ADMIN_CLIENT_SECRET,
      SHOPIFY_CATALOG_LOCATION_ID: process.env.SHOPIFY_CATALOG_LOCATION_ID,
      SHOPIFY_CATALOG_PUBLICATION_ID:
        process.env.SHOPIFY_CATALOG_PUBLICATION_ID,
      SHOPIFY_STORE_DOMAIN: process.env.SHOPIFY_STORE_DOMAIN,
    },
    server: {
      SHOPIFY_ADMIN_ACCESS_TOKEN: z.string().optional(),
      SHOPIFY_ADMIN_CLIENT_ID: z.string().optional(),
      SHOPIFY_ADMIN_CLIENT_SECRET: z.string().optional(),
      SHOPIFY_CATALOG_LOCATION_ID: z.string().optional(),
      SHOPIFY_CATALOG_PUBLICATION_ID: z.string().optional(),
      SHOPIFY_STORE_DOMAIN: z.string().optional(),
    },
  });
