import { keys as auth } from "@repo/auth/keys";
import { keys as observability } from "@repo/observability/keys";
import { createEnv } from "@t3-oss/env-nextjs";

export const env = createEnv({
  extends: [auth(), observability()],
  runtimeEnv: {},
});
