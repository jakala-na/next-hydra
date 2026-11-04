import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const registrationApiKeys = () =>
  createEnv({
    client: { NEXT_PUBLIC_WEB_URL: z.string().url() },
    runtimeEnv: {
      ADMIN_URL: process.env.ADMIN_URL,
      NEXT_PUBLIC_WEB_URL: process.env.NEXT_PUBLIC_WEB_URL,
      REGISTRATION_APPROVER_EMAIL: process.env.REGISTRATION_APPROVER_EMAIL,
    },
    server: {
      ADMIN_URL: z.string().url(),
      REGISTRATION_APPROVER_EMAIL: z.string().email(),
    },
  });
