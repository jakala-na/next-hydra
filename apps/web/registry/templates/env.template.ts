import { keys as cms } from "@repo/cms/keys";
import { keys as observability } from "@repo/observability/keys";
import { keys as rateLimit } from "@repo/rate-limit/keys";
import { keys as security } from "@repo/security/keys";
import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

import { webClientEnvFields, webServerEnvFields } from "./env-schema";

/*{% echo imports %}*/

export const env = createEnv({
  client: { ...webClientEnvFields, NEXT_PUBLIC_WEB_URL: z.string().url() },
  clientPrefix: "NEXT_PUBLIC_",
  extends: [
    cms(),
    /*{% if enabled.environment %}*/
    {/*{{ slots.environment }}*/},
    /*{% endif %}*/
    observability(),
    security(),
    rateLimit(),
  ],
  runtimeEnvStrict: {
    CMS_HOMEPAGE_SLUG: process.env.CMS_HOMEPAGE_SLUG,
    NEXT_PUBLIC_WEB_URL: process.env.NEXT_PUBLIC_WEB_URL,
    REVALIDATION_SECRET: process.env.REVALIDATION_SECRET,
  },
  server: webServerEnvFields,
});
