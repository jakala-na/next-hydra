import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

export const keys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      RESEND_FROM: process.env.RESEND_FROM,
      RESEND_TOKEN: process.env.RESEND_TOKEN,
    },
    server: {
      RESEND_FROM: z.string().email(),
      RESEND_TOKEN: z.string().startsWith("re_"),
    },
  });
