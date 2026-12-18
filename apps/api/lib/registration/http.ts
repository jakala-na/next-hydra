import { Layer } from "effect";
import { HttpServerResponse } from "effect/http";

import { registrationLayer } from "./runtime";
import { registrationWorkflowLayer } from "./workflow-runtime";

export const registrationRuntime = registrationLayer.pipe(
  Layer.provideMerge(registrationWorkflowLayer)
);
export const onboardingUnavailable = HttpServerResponse.jsonUnsafe(
  {
    code: "registration_onboarding_not_supported",
    message:
      "Registration onboarding is not supported by the selected authentication provider.",
  },
  { status: 501 }
);
