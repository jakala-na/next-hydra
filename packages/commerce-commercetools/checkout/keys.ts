import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const keys = () =>
  createEnv({
    runtimeEnv: {
      COMMERCETOOLS_CHECKOUT_APPLICATION_KEY:
        process.env.COMMERCETOOLS_CHECKOUT_APPLICATION_KEY,
    },
    server: { COMMERCETOOLS_CHECKOUT_APPLICATION_KEY: z.string().min(1) },
  });
