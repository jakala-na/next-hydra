import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

export const keys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
      UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    },
    server: {
      UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
      UPSTASH_REDIS_REST_URL: z.string().url().optional(),
    },
  });
