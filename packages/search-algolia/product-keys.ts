import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

export const keys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    emptyStringAsUndefined: true,
    runtimeEnvStrict: {
      ALGOLIA_PRICE_CUSTOMER_GROUP_IDS:
        process.env.ALGOLIA_PRICE_CUSTOMER_GROUP_IDS,
    },
    server: { ALGOLIA_PRICE_CUSTOMER_GROUP_IDS: z.string().trim().optional() },
  });
