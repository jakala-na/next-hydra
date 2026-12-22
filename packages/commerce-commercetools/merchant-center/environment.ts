import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

export const merchantCenterApiKeys = () =>
  createEnv({
    client: { NEXT_PUBLIC_API_URL: z.string().url() },
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      MERCHANT_CENTER_CLOUD: process.env.MERCHANT_CENTER_CLOUD,
      MERCHANT_CENTER_ENTRY_POINT: process.env.MERCHANT_CENTER_ENTRY_POINT,
      NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    },
    server: {
      MERCHANT_CENTER_CLOUD: z
        .enum(["gcp-us", "gcp-eu", "gcp-au", "aws-us", "aws-eu"])
        .default("gcp-us"),
      MERCHANT_CENTER_ENTRY_POINT: z.string().default("admin"),
    },
  });
