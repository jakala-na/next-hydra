import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

export const registrationApiKeys = () => {
  const reviewUrl = process.env.REGISTRATION_REVIEW_URL?.trim();
  return createEnv({
    client: { NEXT_PUBLIC_WEB_URL: z.string().url() },
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      NEXT_PUBLIC_WEB_URL: process.env.NEXT_PUBLIC_WEB_URL,
      REGISTRATION_APPROVER_EMAIL: process.env.REGISTRATION_APPROVER_EMAIL,
      REGISTRATION_REVIEW_URL:
        (reviewUrl === "" ? undefined : reviewUrl) ??
        (process.env.ADMIN_URL
          ? new URL("/registration-approvals", process.env.ADMIN_URL).href
          : undefined),
    },
    server: {
      REGISTRATION_APPROVER_EMAIL: z.string().email(),
      REGISTRATION_REVIEW_URL: z.string().url(),
    },
  });
};
