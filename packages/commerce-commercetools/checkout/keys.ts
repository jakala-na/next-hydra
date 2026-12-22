import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

export const keys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      COMMERCETOOLS_CHECKOUT_APPLICATION_KEY:
        process.env.COMMERCETOOLS_CHECKOUT_APPLICATION_KEY,
    },
    server: { COMMERCETOOLS_CHECKOUT_APPLICATION_KEY: z.string().min(1) },
  });
