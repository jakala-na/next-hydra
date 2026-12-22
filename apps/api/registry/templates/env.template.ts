/*{% echo imports %}*/
import { keys as observability } from "@repo/observability/keys";
import { createEnv } from "@t3-oss/env-core/explicit";

export const env = createEnv({
  client: {},
  clientPrefix: "NEXT_PUBLIC_",
  extends: [
    observability(),
    /*{% if enabled.environments %}*/
    /*{% echo slots.environments | append: ',' %}*/
    /*{% endif %}*/
  ],
  runtimeEnvStrict: {},
});
