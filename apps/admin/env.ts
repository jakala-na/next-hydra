import { keys as auth } from "@repo/auth/keys";
import { keys as observability } from "@repo/observability/keys";
import { createEnv } from "@t3-oss/env-core/explicit";

export const env = createEnv({
  client: {},
  clientPrefix: "NEXT_PUBLIC_",
  extends: [auth(), observability()],
  runtimeEnvStrict: {},
});
