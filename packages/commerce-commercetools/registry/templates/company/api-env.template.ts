/*{% echo imports %}*/
import {
  keys as auth,
  adminKeys as adminAuth,
  webhookKeys,
} from "@repo/auth/keys";
import { keys as commerceKeys } from "@repo/commerce-provider/keys";
import { keys as email } from "@repo/email/keys";
import { configurePortlessEnvironment } from "@repo/next-config/portless";
import { keys as observability } from "@repo/observability/keys";
import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";
configurePortlessEnvironment("api");
export const env = createEnv({
  extends: [
    auth(),
    adminAuth(),
    webhookKeys(),
    commerceKeys(),
    email(),
    observability(),
    /*{% if enabled.environments %}*/
    /*{% echo slots.environments | append: ',' %}*/
    /*{% endif %}*/
  ],
  client: { NEXT_PUBLIC_WEB_URL: z.string().url() },
  server: {
    ADMIN_URL: z.string().url(),
    REGISTRATION_APPROVER_EMAIL: z.string().email(),
    ANALYZE: z.string().optional(),
    VERCEL: z.string().optional(),
  },
  runtimeEnv: {
    NEXT_PUBLIC_WEB_URL: process.env.NEXT_PUBLIC_WEB_URL,
    ADMIN_URL: process.env.ADMIN_URL,
    REGISTRATION_APPROVER_EMAIL: process.env.REGISTRATION_APPROVER_EMAIL,
    ANALYZE: process.env.ANALYZE,
    VERCEL: process.env.VERCEL,
  },
});
