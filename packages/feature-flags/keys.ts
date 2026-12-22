import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

export const keys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      FLAGS_SECRET: process.env.FLAGS_SECRET,
    },
    server: {
      FLAGS_SECRET: z.string().optional(),
    },
  });
