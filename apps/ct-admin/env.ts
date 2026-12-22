import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

export const publicKeys = () =>
  createEnv({
    client: {
      NEXT_PUBLIC_API_URL: z.string().url().optional(),
      NEXT_PUBLIC_CT_ADMIN_APPLICATION_ID: z.string().optional(),
      NEXT_PUBLIC_CT_ADMIN_CLOUD: z.string().default("gcp-us"),
      NEXT_PUBLIC_CT_ADMIN_ENTRY_POINT: z.string().default("admin"),
      NEXT_PUBLIC_CT_ADMIN_PROJECT_KEY: z.string().optional(),
      NEXT_PUBLIC_CT_ADMIN_TEAM_ID: z.string().optional(),
      NEXT_PUBLIC_CT_ADMIN_URL: z.string().url().optional(),
    },
    clientPrefix: "NEXT_PUBLIC_",
    emptyStringAsUndefined: true,
    runtimeEnvStrict: {
      NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
      NEXT_PUBLIC_CT_ADMIN_APPLICATION_ID:
        process.env.NEXT_PUBLIC_CT_ADMIN_APPLICATION_ID,
      NEXT_PUBLIC_CT_ADMIN_CLOUD: process.env.NEXT_PUBLIC_CT_ADMIN_CLOUD,
      NEXT_PUBLIC_CT_ADMIN_ENTRY_POINT:
        process.env.NEXT_PUBLIC_CT_ADMIN_ENTRY_POINT,
      NEXT_PUBLIC_CT_ADMIN_PROJECT_KEY:
        process.env.NEXT_PUBLIC_CT_ADMIN_PROJECT_KEY,
      NEXT_PUBLIC_CT_ADMIN_TEAM_ID: process.env.NEXT_PUBLIC_CT_ADMIN_TEAM_ID,
      NEXT_PUBLIC_CT_ADMIN_URL: process.env.NEXT_PUBLIC_CT_ADMIN_URL,
    },
  });
